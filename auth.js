(function () {
  const PHONE_KEY = "sadbhavna_user_phone";
  const KNOWN_PHONES_KEY = "sadbhavna_known_phones";
  let syncTimer = null;
  let toastTimer = null;

  function normalizePhone(v) {
    const d = String(v || "").replace(/\D/g, "");
    return d.length >= 10 ? d.slice(-10) : d;
  }

  function getPhone() {
    try {
      return normalizePhone(localStorage.getItem(PHONE_KEY) || "");
    } catch (e) {
      return "";
    }
  }

  function ensureToast() {
    if (document.getElementById("saWelcomeToast")) return;
    const style = document.createElement("style");
    style.id = "sadbhavnaAuthToastStyle";
    style.textContent = `
      .sa-welcome-toast{
        position:fixed;top:16px;left:50%;transform:translateX(-50%) translateY(-100px);
        z-index:1400;background:#0f172a;color:#00ff99;border:1px solid rgba(0,255,153,0.55);
        padding:11px 18px;border-radius:999px;font-size:13.5px;font-weight:800;
        box-shadow:0 12px 32px rgba(0,0,0,0.65);transition:transform 0.3s cubic-bezier(0.22,1,0.36,1);
        max-width:92vw;text-align:center;font-family:Arial,sans-serif;
      }
      .sa-welcome-toast.show{transform:translateX(-50%) translateY(0);}
    `;
    document.head.appendChild(style);
    const toast = document.createElement("div");
    toast.id = "saWelcomeToast";
    toast.className = "sa-welcome-toast";
    document.body.appendChild(toast);
  }

  function showWelcomeToast(msg) {
    ensureToast();
    const t = document.getElementById("saWelcomeToast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 3400);
  }

  function openLoginPage(nextPage) {
    const target = nextPage || (window.location.pathname.endsWith("/profile.html") ? "profile.html" : "index.html?nav=1");
    window.location.href = "login.html?next=" + encodeURIComponent(target);
  }

  function applyAccountToLocalStorage(phone, user, remoteOrders) {
    localStorage.setItem(PHONE_KEY, phone);
    let existingProf = {};
    try { existingProf = JSON.parse(localStorage.getItem("sadbhavna_profile") || "{}") || {}; } catch (e) {}

    const mergedProf = {
      name: (user && user.name) || existingProf.name || "",
      room: (user && user.room) || existingProf.room || "",
      hostel: (user && user.hostel) || existingProf.hostel || "",
      phone: phone
    };
    localStorage.setItem("sadbhavna_profile", JSON.stringify(mergedProf));

    if (user && Array.isArray(user.favs)) {
      localStorage.setItem("sadbhavna_favs", JSON.stringify(user.favs));
    }
    if (user && user.cart && typeof user.cart === "object") {
      const hasRemoteCart = Object.values(user.cart).some(q => Number(q) > 0);
      if (hasRemoteCart) {
        localStorage.setItem("sadbhavna_cart", JSON.stringify(user.cart));
      }
    }
    if (Array.isArray(remoteOrders) && remoteOrders.length) {
      localStorage.setItem("orders", JSON.stringify(remoteOrders.slice().reverse()));
    }
  }

  async function loginWithPhone(rawPhone) {
    const phone = normalizePhone(rawPhone);
    let knownLocally = false;
    try {
      const known = JSON.parse(localStorage.getItem(KNOWN_PHONES_KEY) || "[]") || [];
      knownLocally = known.includes(phone);
      if (!knownLocally) {
        known.push(phone);
        localStorage.setItem(KNOWN_PHONES_KEY, JSON.stringify(known));
      }
    } catch (e) {}

    let returning = knownLocally;
    let user = { phone };
    let orders = [];

    try {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "login", phone })
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) {
          returning = Boolean(data.returning || knownLocally);
          user = data.user || user;
          orders = Array.isArray(data.orders) ? data.orders : [];
        }
      }
    } catch (e) {}

    applyAccountToLocalStorage(phone, user, orders);
    updateHeaderLoginPill();
    return { returning, user, orders };
  }

  function syncAccountData(extra) {
    const phone = getPhone();
    if (phone.length !== 10) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () {
      let prof = {};
      let favs = [];
      let cart = {};
      try { prof = JSON.parse(localStorage.getItem("sadbhavna_profile") || "{}") || {}; } catch (e) {}
      try { favs = JSON.parse(localStorage.getItem("sadbhavna_favs") || "[]") || []; } catch (e) {}
      try { cart = JSON.parse(localStorage.getItem("sadbhavna_cart") || "{}") || {}; } catch (e) {}

      const payload = Object.assign({
        action: "sync",
        phone,
        name: prof.name || "",
        room: prof.room || "",
        hostel: prof.hostel || "",
        favs,
        cart
      }, extra || {});

      fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body: JSON.stringify(payload)
      }).catch(() => {});
    }, 500);
  }

  function logout() {
    try {
      localStorage.removeItem(PHONE_KEY);
      localStorage.removeItem("sadbhavna_profile");
      localStorage.removeItem("orders");
      localStorage.removeItem("sadbhavna_favs");
      localStorage.removeItem("sadbhavna_cart");
    } catch (e) {}
    window.location.replace("login.html");
  }

  function updateHeaderLoginPill() {
    const pill = document.getElementById("headerLoginPill");
    if (!pill) return;
    const phone = getPhone();
    if (phone) {
      pill.href = "profile.html";
      pill.innerHTML = `<i class="fa-solid fa-user"></i>`;
      pill.title = "My Account";
    } else {
      pill.href = "login.html";
      pill.innerHTML = `<i class="fa-solid fa-right-to-bracket"></i> <span>Login</span>`;
      pill.title = "Sign in";
    }
  }

  function enforceLoginGuard() {
    const p = window.location.pathname.toLowerCase();
    const isPublicAuthExempt = p.endsWith("/login.html") || p.endsWith("/login") || p.endsWith("/admin.html") || p.endsWith("/admin") || p.endsWith("/terms.html") || p.endsWith("/terms");
    if (!isPublicAuthExempt && getPhone().length !== 10) {
      const current = (window.location.pathname.split("/").pop() || "index.html") + window.location.search;
      window.location.replace("login.html?next=" + encodeURIComponent(current));
      return false;
    }
    return true;
  }

  async function init() {
    if (!enforceLoginGuard()) return;
    updateHeaderLoginPill();
    const phone = getPhone();
    if (phone.length === 10) {
      try {
        const res = await fetch("/api/users?phone=" + encodeURIComponent(phone), { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (data && data.ok) {
            applyAccountToLocalStorage(phone, data.user, data.orders);
            if (typeof window.onSadbhavnaAuthChange === "function") {
              window.onSadbhavnaAuthChange(data.user, data.orders || [], true);
            }
          }
        }
      } catch (e) {}
    }
  }

  window.SadbhavnaAuth = {
    getPhone,
    openLoginModal: openLoginPage,
    openLoginPage,
    loginWithPhone,
    syncAccountData,
    logout,
    updateHeaderLoginPill
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

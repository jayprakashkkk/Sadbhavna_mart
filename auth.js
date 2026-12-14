(function () {
  const PHONE_KEY = "sadbhavna_user_phone";
  const KNOWN_PHONES_KEY = "sadbhavna_known_phones";
  const SKIPPED_SESSION_KEY = "sadbhavna_login_skipped";
  let syncTimer = null;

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

  function ensureStylesAndModal() {
    if (document.getElementById("sadbhavnaAuthModal")) return;

    const style = document.createElement("style");
    style.id = "sadbhavnaAuthStyles";
    style.textContent = `
      .sa-auth-backdrop{
        display:none;position:fixed;inset:0;z-index:1300;
        background:rgba(0,0,0,0.78);backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);
        align-items:center;justify-content:center;padding:16px;
      }
      .sa-auth-backdrop.open{display:flex;}
      .sa-auth-box{
        width:100%;max-width:400px;background:#0f172a;
        border:1px solid rgba(0,255,153,0.38);border-radius:22px;padding:22px 20px;
        box-shadow:0 24px 64px rgba(0,0,0,0.8), 0 0 32px rgba(0,255,153,0.12);
        color:#f8fafc;font-family:Arial,sans-serif;
      }
      .sa-auth-badge{
        display:inline-flex;align-items:center;gap:6px;padding:5px 11px;
        border-radius:999px;background:rgba(0,255,153,0.12);border:1px solid rgba(0,255,153,0.3);
        color:#00ff99;font-size:11.5px;font-weight:800;margin-bottom:10px;
      }
      .sa-auth-box h2{font-size:21px;font-weight:800;color:#fff;margin-bottom:6px;}
      .sa-auth-box p{font-size:13px;color:#94a3b8;line-height:1.45;margin-bottom:14px;}
      .sa-auth-inp{
        width:100%;padding:13px 14px;border-radius:12px;
        border:1px solid rgba(255,255,255,0.16);background:rgba(2,6,23,0.85);
        color:#fff;font-size:16px;font-weight:700;letter-spacing:1px;outline:none;margin-bottom:10px;
      }
      .sa-auth-inp:focus{border-color:#00ff99;box-shadow:0 0 0 3px rgba(0,255,153,0.16);}
      .sa-auth-err{color:#f87171;font-size:12.5px;min-height:18px;margin-bottom:8px;font-weight:600;}
      .sa-auth-btn{
        width:100%;padding:13px;border:none;border-radius:12px;
        background:linear-gradient(90deg,#00ff99,#10b981);color:#022c22;
        font-size:15px;font-weight:800;cursor:pointer;
      }
      .sa-auth-btn:disabled{opacity:0.65;cursor:wait;}
      .sa-auth-skip{
        width:100%;margin-top:8px;padding:10px;border:none;background:transparent;
        color:#94a3b8;font-size:13px;font-weight:600;cursor:pointer;
      }
      .sa-welcome-toast{
        position:fixed;top:16px;left:50%;transform:translateX(-50%) translateY(-100px);
        z-index:1400;background:#0f172a;color:#00ff99;border:1px solid rgba(0,255,153,0.55);
        padding:11px 18px;border-radius:999px;font-size:13.5px;font-weight:800;
        box-shadow:0 12px 32px rgba(0,0,0,0.65);transition:transform 0.3s cubic-bezier(0.22,1,0.36,1);
        max-width:92vw;text-align:center;
      }
      .sa-welcome-toast.show{transform:translateX(-50%) translateY(0);}
    `;
    document.head.appendChild(style);

    const modal = document.createElement("div");
    modal.id = "sadbhavnaAuthModal";
    modal.className = "sa-auth-backdrop";
    modal.innerHTML = `
      <div class="sa-auth-box">
        <div class="sa-auth-badge">📱 Instant Phone Login • No OTP</div>
        <h2>Sadbhavna Mart</h2>
        <p>Apna 10-digit phone number daalein — profile, wishlist, cart aur saare orders har device par sync rahenge.</p>
        <input type="tel" id="saPhoneInput" class="sa-auth-inp" maxlength="14" inputmode="numeric" placeholder="e.g. 9876543210">
        <div class="sa-auth-err" id="saPhoneErr"></div>
        <button type="button" class="sa-auth-btn" id="saLoginSubmitBtn">Login / Continue</button>
        <button type="button" class="sa-auth-skip" id="saLoginSkipBtn">Skip for now</button>
      </div>
    `;
    document.body.appendChild(modal);

    const toast = document.createElement("div");
    toast.id = "saWelcomeToast";
    toast.className = "sa-welcome-toast";
    document.body.appendChild(toast);

    const inp = document.getElementById("saPhoneInput");
    document.getElementById("saLoginSubmitBtn").addEventListener("click", function () {
      loginWithPhone(inp.value);
    });
    inp.addEventListener("keydown", function (e) {
      if (e.key === "Enter") loginWithPhone(inp.value);
    });
    document.getElementById("saLoginSkipBtn").addEventListener("click", function () {
      try { sessionStorage.setItem(SKIPPED_SESSION_KEY, "1"); } catch (e) {}
      closeLoginModal();
    });
    modal.addEventListener("click", function (e) {
      if (e.target === modal) {
        try { sessionStorage.setItem(SKIPPED_SESSION_KEY, "1"); } catch (err) {}
        closeLoginModal();
      }
    });
  }

  let toastTimer = null;
  function showWelcomeToast(msg) {
    ensureStylesAndModal();
    const t = document.getElementById("saWelcomeToast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 3600);
  }

  function openLoginModal() {
    ensureStylesAndModal();
    const modal = document.getElementById("sadbhavnaAuthModal");
    const inp = document.getElementById("saPhoneInput");
    const err = document.getElementById("saPhoneErr");
    err.textContent = "";
    inp.value = getPhone() || "";
    modal.classList.add("open");
    setTimeout(() => { try { inp.focus(); } catch (e) {} }, 80);
  }

  function closeLoginModal() {
    const modal = document.getElementById("sadbhavnaAuthModal");
    if (modal) modal.classList.remove("open");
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
      // orders.html expects oldest->newest in localStorage ("orders") so .reverse() shows newest first
      const chronological = remoteOrders.slice().reverse();
      localStorage.setItem("orders", JSON.stringify(chronological));
    }
  }

  async function loginWithPhone(rawPhone) {
    ensureStylesAndModal();
    const phone = normalizePhone(rawPhone);
    const err = document.getElementById("saPhoneErr");
    const btn = document.getElementById("saLoginSubmitBtn");
    if (phone.length !== 10) {
      err.textContent = "Please enter a valid 10-digit mobile number.";
      return;
    }
    err.textContent = "";
    btn.disabled = true;
    btn.textContent = "Logging in...";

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
    btn.disabled = false;
    btn.textContent = "Login / Continue";
    closeLoginModal();

    const label = (user && user.name) ? user.name : phone;
    if (returning) {
      showWelcomeToast("👋 Welcome back, " + label + "!");
    } else {
      showWelcomeToast("✅ Logged in with " + phone + "!");
    }

    if (typeof window.onSadbhavnaAuthChange === "function") {
      window.onSadbhavnaAuthChange(user, orders, returning);
    }
    updateHeaderLoginPill();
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
      sessionStorage.removeItem(SKIPPED_SESSION_KEY);
    } catch (e) {}
    updateHeaderLoginPill();
    showWelcomeToast("👋 Logged out! Login anytime with your phone.");
    if (typeof window.onSadbhavnaAuthChange === "function") {
      window.onSadbhavnaAuthChange(null, [], false);
    }
  }

  function updateHeaderLoginPill() {
    const pill = document.getElementById("headerLoginPill");
    if (!pill) return;
    const phone = getPhone();
    if (phone) {
      pill.innerHTML = `<i class="fa-solid fa-user-check"></i> <span>${phone.slice(-4)}</span>`;
      pill.title = "Logged in: " + phone;
    } else {
      pill.innerHTML = `<i class="fa-solid fa-right-to-bracket"></i> <span>Login</span>`;
      pill.title = "Login with Phone";
    }
  }

  async function init() {
    ensureStylesAndModal();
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
      return;
    }
    const isStoreHome = window.location.pathname === "/" || window.location.pathname.endsWith("/index.html");
    const skipped = sessionStorage.getItem(SKIPPED_SESSION_KEY) === "1";
    if (isStoreHome && !skipped) {
      setTimeout(openLoginModal, 450);
    }
  }

  window.SadbhavnaAuth = {
    getPhone,
    openLoginModal,
    closeLoginModal,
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

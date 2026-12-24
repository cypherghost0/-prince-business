/* =========================================================
   SAFE RENDERING HELPERS
   Values from the server can be edited by other staff accounts,
   so everything placed into HTML goes through these helpers.
========================================================= */

const AVATAR_PLACEHOLDER = "assets/avatar-placeholder.svg";

function jsArg(value) {
    return safe(JSON.stringify(value === undefined ? null : value));
}

function safeImageSrc(value, fallback = AVATAR_PLACEHOLDER) {
    const src = typeof value === "string" ? value.trim() : "";
    if (/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(src) ||
        /^(assets\/|https:\/\/)[^"'<>\s]*$/.test(src))
        return src;
    return fallback;
}

function safePdfHref(value) {
    return typeof value === "string" &&
        /^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(value)
        ? value
        : "";
}

// Browsers block opening data: URLs directly, so PDFs open as blob URLs.
document.addEventListener("click", event => {
    const link = event.target.closest ? event.target.closest("[data-pdf]") : null;
    if (!link)
        return;
    event.preventDefault();
    const dataUrl = safePdfHref(link.dataset.pdf);
    if (!dataUrl) {
        showToast("This PDF file is not available.", "error");
        return;
    }
    const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++)
        bytes[index] = binary.charCodeAt(index);
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
});

let workers = JSON.parse(
    localStorage.getItem("bar_workers") || "[]"
);

let products = JSON.parse(
    localStorage.getItem("bar_products") || "[]"
);

let cashierInventories = JSON.parse(
    localStorage.getItem("bar_cashier_inventories") || "{}"
);

let jibuStartupMaterials = JSON.parse(
    localStorage.getItem("bar_jibu_startup_materials") || "{}"
);

let businessCapitalAllocations = JSON.parse(
    localStorage.getItem("bar_business_capital_allocations") || "{}"
);

let startupCapitalEvaluations = JSON.parse(
    localStorage.getItem("bar_startup_capital_evaluations") || "{}"
);

let editingStartupMaterial = null;

const managedBusinessAccountRoles = [
    "AGENCY BANKING",
    "MTN EXPRESS SHOP",
    "AIRTEL MONEY SHOP"
];

const registrationAssignableRoles = [
    "OWNER",
    "STOCK",
    "CASHIER",
    "WAITER",
    "JIBU",
    "AGENCY BANKING",
    "MTN EXPRESS SHOP",
    "AIRTEL MONEY SHOP"
];

const ownProductShopRoles = ["MTN EXPRESS SHOP", "AIRTEL MONEY SHOP"];
const salesInventoryRoles = ["CASHIER", "JIBU", ...ownProductShopRoles];
const stockRequestRoles = salesInventoryRoles;
const stockInventoryRoles = salesInventoryRoles;
const ownerRoutedStockRequestRoles = [
    "AGENCY BANKING",
    "MTN EXPRESS SHOP",
    "AIRTEL MONEY SHOP"
];

let selectedManagedAccountRole = "";

let businessReports = JSON.parse(
    localStorage.getItem("bar_business_reports") || "[]"
);

let agencyBanks = JSON.parse(
    localStorage.getItem("bar_agency_banks") || "{}"
);

let sales = JSON.parse(
    localStorage.getItem("bar_sales") || "[]"
);

let purchaseOrders = JSON.parse(
    localStorage.getItem("bar_purchase_orders") || "[]"
);

let business = JSON.parse(
    localStorage.getItem("bar_business") ||
    JSON.stringify({
        name: "MY BAR",
        location: "Kigali, Rwanda",
        phone: "",
        logo: ""
    })
);

let currentUser = null;

let cart = [];

document.querySelectorAll("[data-password-toggle]").forEach(function (button) {
    button.addEventListener("click", function () {
        const passwordInput = document.getElementById(button.dataset.passwordToggle);
        if (!passwordInput)
            return;

        const isVisible = passwordInput.type === "text";
        passwordInput.type = isVisible ? "password" : "text";
        button.textContent = isVisible ? "Show" : "Hide";
        button.setAttribute("aria-label", isVisible ? "Show password" : "Hide password");
        button.setAttribute("aria-pressed", String(!isVisible));
    });
});

let loginSecurity = JSON.parse(
    localStorage.getItem("bar_login_security") || "{}"
);


/* =========================================================
   NEW: STOCK REQUESTS + ACTIVITY LOG (added)
========================================================= */

let stockRequests = JSON.parse(
    localStorage.getItem("bar_stock_requests") || "[]"
);

let activityLog = JSON.parse(
    localStorage.getItem("bar_activity_log") || "[]"
);

localStorage.removeItem("bar_pending_user_approvals");
let pendingUserApprovals = [];

let stockProfitReports = JSON.parse(
    localStorage.getItem("bar_stock_profit_reports") || "[]"
);

migrateLegacyCashierInventory();


function todayKey() {

    return new Date()
        .toISOString()
        .slice(0, 10);

}


/* ---------- Business time zone (Africa/Kigali unless APP_TIMEZONE says otherwise) ---------- */

function businessTimeZone() {
    return window.appConfig?.timeZone || "Africa/Kigali";
}

/** YYYY-MM-DD of a moment in the business time zone. */
function businessDateKey(moment = new Date()) {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-US", {
            timeZone: businessTimeZone(), year: "numeric", month: "2-digit", day: "2-digit"
        }).formatToParts(moment).map(part => [part.type, part.value])
    );
    return `${parts.year}-${parts.month}-${parts.day}`;
}

/** A sale's id is the Date.now() of the moment it was recorded. */
function saleTimestamp(sale) {
    const id = Number(sale && sale.id);
    return Number.isFinite(id) && id > 1e12 && id < 1e13 ? id : null;
}

/** The business-time-zone day of a sale (older records without a timestamp keep their dateKey). */
function saleDayKey(sale) {
    const timestamp = saleTimestamp(sale);
    return timestamp ? businessDateKey(new Date(timestamp)) : String((sale && sale.dateKey) || "");
}

/* ---------- Report date selection: a From-To range or several specific days ---------- */

const MAX_REPORT_DAYS = 366;
const reportDateFilters = {};

function shiftDateKey(dateKey, days) {
    const date = new Date(`${dateKey}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

function formatDateKey(dateKey) {
    const date = new Date(`${dateKey}T00:00:00Z`);
    return Number.isNaN(date.getTime())
        ? dateKey
        : new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

function reportDateField(filter, name) {
    return filter.root.querySelector(`[data-field="${name}"]`);
}

function syncReportDateFilter(filter) {
    filter.root.querySelectorAll("[data-mode]").forEach(button =>
        button.setAttribute("aria-pressed", String(button.dataset.mode === filter.mode))
    );
    filter.root.querySelectorAll("[data-panel]").forEach(panel =>
        panel.classList.toggle("hidden", panel.dataset.panel !== filter.mode)
    );
    reportDateField(filter, "chips").innerHTML = filter.dates.map(dateKey => `
        <span class="report-date-chip">${safe(formatDateKey(dateKey))}<button type="button" data-date="${safe(dateKey)}" aria-label="Remove ${safe(formatDateKey(dateKey))}">×</button></span>
    `).join("");
}

/**
 * Wires a .report-date-filter once. On first use the range is set to today
 * (business time zone) when defaultToday is true. Returns the filter state.
 */
function ensureReportDateFilter(id, onChange, defaultToday) {

    if (reportDateFilters[id])
        return reportDateFilters[id];

    const root = document.getElementById(id);
    if (!root)
        return null;

    const filter = { id, root, mode: "range", dates: [] };
    reportDateFilters[id] = filter;

    root.querySelectorAll("[data-mode]").forEach(button => button.addEventListener("click", () => {
        filter.mode = button.dataset.mode;
        syncReportDateFilter(filter);
        onChange();
    }));
    reportDateField(filter, "from").addEventListener("change", onChange);
    reportDateField(filter, "to").addEventListener("change", onChange);
    reportDateField(filter, "pick").addEventListener("change", event => {
        const value = event.target.value;
        if (/^\d{4}-\d{2}-\d{2}$/.test(value) && !filter.dates.includes(value)) {
            filter.dates.push(value);
            filter.dates.sort();
        }
        event.target.value = "";
        syncReportDateFilter(filter);
        onChange();
    });
    reportDateField(filter, "chips").addEventListener("click", event => {
        const button = event.target.closest("button[data-date]");
        if (!button)
            return;
        filter.dates = filter.dates.filter(dateKey => dateKey !== button.dataset.date);
        syncReportDateFilter(filter);
        onChange();
    });

    if (defaultToday)
        setReportDateRange(id, businessDateKey(), businessDateKey());
    syncReportDateFilter(filter);
    return filter;
}

function setReportDateRange(id, from, to) {
    const filter = reportDateFilters[id];
    if (!filter)
        return;
    filter.mode = "range";
    filter.dates = [];
    reportDateField(filter, "from").value = from;
    reportDateField(filter, "to").value = to;
    syncReportDateFilter(filter);
}

/**
 * The selected days, oldest first. days is null when nothing is selected and
 * allowAll is true (every date). error explains an invalid selection.
 */
function readReportDateFilter(id, allowAll = false) {

    const filter = reportDateFilters[id];
    let result;

    if (!filter) {
        result = { days: [], error: "" };
    } else if (filter.mode === "dates") {
        result = filter.dates.length
            ? { days: filter.dates.slice(), error: "" }
            : allowAll ? { days: null, error: "" } : { days: [], error: "Add at least one date." };
    } else {
        const from = reportDateField(filter, "from").value;
        const to = reportDateField(filter, "to").value;
        if (!from && !to) {
            result = allowAll ? { days: null, error: "" } : { days: [], error: "Choose a From and To date." };
        } else {
            const start = from || to;
            const end = to || from;
            if (start > end) {
                result = { days: [], error: "The From date must be on or before the To date." };
            } else {
                const days = [];
                for (let day = start; day <= end && days.length <= MAX_REPORT_DAYS; day = shiftDateKey(day, 1))
                    days.push(day);
                result = days.length > MAX_REPORT_DAYS
                    ? { days: [], error: `Choose a range of up to ${MAX_REPORT_DAYS} days.` }
                    : { days, error: "" };
            }
        }
    }

    if (filter) {
        const errorElement = reportDateField(filter, "error");
        errorElement.textContent = result.error;
        errorElement.classList.toggle("hidden", !result.error);
    }
    return result;
}

/** Per-day rows plus a combined total row. rows: [{ date, cells: [html, ...] }], totals: [html, ...]. */
function renderDayBreakdown(tbodyId, rows, totals, emptyText) {
    const tbody = document.getElementById(tbodyId);
    if (!tbody)
        return;
    const columnCount = totals.length + 1;
    tbody.innerHTML = rows.length
        ? rows.map(row => `
            <tr>
                <td>${safe(formatDateKey(row.date))}</td>
                ${row.cells.map(cell => `<td>${cell}</td>`).join("")}
            </tr>
        `).join("") + (rows.length > 1 ? `
            <tr class="report-day-total">
                <td><strong>Total (${rows.length} days)</strong></td>
                ${totals.map(cell => `<td><strong>${cell}</strong></td>`).join("")}
            </tr>
        ` : "")
        : `<tr><td colspan="${columnCount}" class="activity-empty">${safe(emptyText)}</td></tr>`;
}


function saleTimeLabel(sale) {
    const timestamp = saleTimestamp(sale);
    return timestamp
        ? new Intl.DateTimeFormat("en-GB", { timeZone: businessTimeZone(), hour: "2-digit", minute: "2-digit" }).format(new Date(timestamp))
        : String(sale.date || "-");
}


function logActivity(type, description) {

    activityLog.push({

        id:
            Date.now() + Math.random(),

        type:
            type,

        by:
            currentUser ? currentUser.name : "System",

        username:
            currentUser ? currentUser.username : "",

        role:
            currentUser ? currentUser.role : "",

        description:
            description,

        dateKey:
            todayKey(),

        dateTime:
            new Date().toLocaleString()

    });

    saveAllData();

}


/* =========================================================
   DEFAULT USERS
========================================================= */

const defaultUsers = JSON.parse(
    localStorage.getItem("bar_default_users") || "null"
) || [

    {
        username: "",
        password: "",
        role: "OWNER",
        name: "Business Owner"
    },

    {
        username: "",
        password: "",
        role: "STOCK",
        name: "Stock Manager"
    },

    {
        username: "",
        password: "",
        role: "CASHIER",
        name: "Cashier"
    },

    {
        username: "",
        password: "",
        role: "IT",
        name: "IT System Manager"
    }

].filter(user => user.username && user.username.trim());


/* =========================================================
   LOGIN
========================================================= */

function loginSecurityKey(role, username) {

    return `${role}:${username.trim().toLowerCase()}`;
}


function normalizeRoleCode(role) {

    const roleMap = {
        "BUSINESS OWNER": "OWNER",
        "STOCK MANAGER": "STOCK",
        CASHIER: "CASHIER",
        JIBU: "JIBU",
        WAITER: "WAITER",
        "AGENCY BANKING": "AGENCY BANKING",
        "MTN EXPRESS SHOP": "MTN EXPRESS SHOP",
        "AIRTEL MONEY SHOP": "AIRTEL MONEY SHOP",
        IT: "IT",
        "IT SYSTEM MANAGER": "IT"
    };

    return roleMap[role] || role || "";
}


function isStrongPassword(password) {

    return password.length >= 8 &&
        /[A-Z]/.test(password) &&
        /[a-z]/.test(password) &&
        /[0-9]/.test(password) &&
        /[^A-Za-z0-9]/.test(password);
}


function findKnownAccount(username) {

    const cleanUsername = (username || "").trim();

    if (!cleanUsername)
        return null;

    const usernameLower = cleanUsername.toLowerCase();

    const defaultAccount = defaultUsers.find(account =>
        (account.username || "").trim().toLowerCase() === usernameLower
    );

    if (defaultAccount)
        return { account: defaultAccount, isBuiltIn: true };

    const workerAccount = workers.find(account =>
        (account.username || "").trim().toLowerCase() === usernameLower
    );

    if (workerAccount)
        return { account: workerAccount, isBuiltIn: false };

    return null;
}


const authenticationEventTypes = new Set([
    "LOGIN_SUCCESS",
    "LOGIN_FAILED",
    "ACCOUNT_LOCKED",
    "LOCKED_LOGIN_ATTEMPT"
]);


function isAuthenticationEvent(entry) {

    return authenticationEventTypes.has(entry.type);
}


function logAuthenticationEvent(account, eventType, description) {

    activityLog.push({
        id: Date.now() + Math.random(),
        type: eventType,
        by: account.name,
        username: account.username,
        role: account.roleCode,
        description,
        dateKey: todayKey(),
        dateTime: new Date().toLocaleString()
    });

    saveAllData();
}

let twoFactorLoginMethod = "";

async function login() {
    const username = document.getElementById("loginUsername").value.trim();
    const password = document.getElementById("loginPassword").value;
    const button = document.getElementById("loginButton");

    if (!username || !password) {
        showLoginMessage("Enter your username and password.");
        return;
    }

    setButtonLoading(button, true, "Signing in…");
    showLoginMessage("");
    try {
        const result = await window.backendRequest("auth/login", {
            method: "POST",
            body: { username, password }
        });
        document.getElementById("loginPassword").value = "";
        if (result.twoFactorRequired) {
            if (result.needsEmail)
                showTwoFactorEmailStep();
            else
                showTwoFactorStep(result.method, result.destination);
            return;
        }
        await finishSignIn(result);
    } catch (error) {
        showLoginMessage(error.message);
        if (error.status === 429)
            showLoginMessage(`${error.message} If you forgot your password, use Forgot Password.`);
    } finally {
        setButtonLoading(button, false);
    }
}

async function finishSignIn(result) {
    currentUser = result.user;
    if (result.config)
        window.appConfig = result.config;
    if (currentUser.twoFactorSetupRequired) {
        openSecurityModal({ required: true });
        return;
    }
    const state = await window.backendRequest("state");
    window.backendHydrateApp(state);
    localStorage.setItem("bar_current_user", JSON.stringify(currentUser));
    localStorage.setItem(SESSION_LAST_ACTIVITY_KEY, String(Date.now()));
    logActivity("LOGIN_SUCCESS", `Signed in as ${currentUser.role}.`);
    startApplication();
}

function showLoginMessage(message, type = "error") {
    const element = document.getElementById("loginMessage");
    if (!element)
        return;
    element.textContent = message || "";
    element.className = `form-message ${type}`;
    element.classList.toggle("hidden", !message);
}

function setButtonLoading(button, loading, label) {
    if (!button)
        return;
    if (loading) {
        button.dataset.label = button.textContent;
        button.textContent = label || "Please wait…";
        button.disabled = true;
        button.classList.add("is-loading");
    } else {
        if (button.dataset.label)
            button.textContent = button.dataset.label;
        button.disabled = false;
        button.classList.remove("is-loading");
    }
}

function showTwoFactorEmailStep() {
    document.getElementById("loginCredentialsStep").classList.add("hidden");
    document.getElementById("twoFactorEmailStep").classList.remove("hidden");
    const input = document.getElementById("twoFactorEmail");
    input.value = "";
    input.focus();
}

async function submitTwoFactorEmail(event) {
    event?.preventDefault();
    const email = document.getElementById("twoFactorEmail").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showLoginMessage("Enter a valid email address.");
        return;
    }
    const button = document.getElementById("twoFactorEmailButton");
    setButtonLoading(button, true, "Sending…");
    try {
        const result = await window.backendRequest("auth/2fa/email", { method: "POST", body: { email } });
        showLoginMessage("");
        document.getElementById("twoFactorEmailStep").classList.add("hidden");
        showTwoFactorStep("email", result.destination);
    } catch (error) {
        if (error.status === 401)
            cancelTwoFactorStep();
        showLoginMessage(error.message);
    } finally {
        setButtonLoading(button, false);
    }
}

function showTwoFactorStep(method, destination) {
    twoFactorLoginMethod = method;
    document.getElementById("loginCredentialsStep").classList.add("hidden");
    document.getElementById("twoFactorStep").classList.remove("hidden");
    document.getElementById("twoFactorResend").classList.toggle("hidden", method === "totp");
    if (method !== "totp")
        startResendCooldown();
    document.getElementById("twoFactorHint").textContent = method === "totp"
        ? "Enter the 6-digit code from your authenticator app."
        : method === "sms"
            ? `We sent a 6-digit code by SMS to ${destination}.`
            : `We sent a 6-digit code by email to ${destination}. Check your spam folder if it does not arrive within a minute.`;
    const input = document.getElementById("twoFactorCode");
    input.value = "";
    input.focus();
}

let resendCooldownTimer = null;

/* The server accepts a new code request only 30 seconds after the last one. */
function startResendCooldown(seconds = 30) {
    const button = document.getElementById("twoFactorResend");
    clearInterval(resendCooldownTimer);
    let remaining = seconds;
    const tick = () => {
        if (remaining <= 0) {
            clearInterval(resendCooldownTimer);
            button.disabled = false;
            button.textContent = "Send a new code";
            return;
        }
        button.disabled = true;
        button.textContent = `Send a new code (${remaining}s)`;
        remaining -= 1;
    };
    tick();
    resendCooldownTimer = setInterval(tick, 1000);
}

function cancelTwoFactorStep() {
    clearInterval(resendCooldownTimer);
    twoFactorLoginMethod = "";
    document.getElementById("twoFactorStep").classList.add("hidden");
    document.getElementById("twoFactorEmailStep").classList.add("hidden");
    document.getElementById("loginCredentialsStep").classList.remove("hidden");
    showLoginMessage("");
    document.getElementById("loginPassword").focus();
}

async function verifyTwoFactorLogin(event) {
    event?.preventDefault();
    const code = document.getElementById("twoFactorCode").value.replace(/\s+/g, "");
    if (!/^[0-9]{6}$/.test(code)) {
        showLoginMessage("Enter the 6-digit code.");
        return;
    }
    const button = document.getElementById("twoFactorVerifyButton");
    setButtonLoading(button, true, "Verifying…");
    try {
        const result = await window.backendRequest("auth/2fa/verify", {
            method: "POST",
            body: { code }
        });
        showLoginMessage("");
        await finishSignIn(result);
    } catch (error) {
        if (error.status === 401)
            cancelTwoFactorStep();
        showLoginMessage(error.message);
    } finally {
        setButtonLoading(button, false);
    }
}

async function resendTwoFactorCode() {
    const button = document.getElementById("twoFactorResend");
    setButtonLoading(button, true, "Sending…");
    try {
        const result = await window.backendRequest("auth/2fa/resend", { method: "POST", body: {} });
        setButtonLoading(button, false);
        showLoginMessage(`A new code was sent to ${result.destination}.`, "success");
        startResendCooldown();
    } catch (error) {
        setButtonLoading(button, false);
        if (error.status === 401)
            cancelTwoFactorStep();
        showLoginMessage(error.message);
    }
}

function openRegistrationModal() {
    const modal = document.getElementById("registrationModal");
    if (modal)
        modal.classList.remove("hidden");
}

function closeRegistrationModal() {
    const modal = document.getElementById("registrationModal");
    if (modal)
        modal.classList.add("hidden");

    document.getElementById("registrationForm").reset();
    document.getElementById("registrationImagePreview").src = AVATAR_PLACEHOLDER;
}

document.getElementById("registrationImage").addEventListener("change", function (event) {
    const image = event.target.files[0];
    if (!image)
        return;
    if (image.type !== "image/jpeg" || image.size > 1_200_000) {
        showToast("Choose a JPG/JPEG profile photo no larger than 1.2 MB.", "error");
        event.target.value = "";
        return;
    }

    readFileAsDataUrl(image)
        .then(data => {
            document.getElementById("registrationImagePreview").src = data;
        })
        .catch(error => showToast(error.message, "error"));
});

document.getElementById("registrationForm").addEventListener("submit", async function (event) {
    event.preventDefault();

    const form = event.currentTarget;
    const image = document.getElementById("registrationImage").files[0];
    const nationalId = document.getElementById("registrationNationalId").files[0];

    if (!image || image.type !== "image/jpeg" || image.size > 1_200_000) {
        showToast("Choose a JPG/JPEG profile photo no larger than 1.2 MB.", "error");
        return;
    }
    if (!nationalId ||
        (nationalId.type !== "application/pdf" || nationalId.size > 1_500_000)) {
        showToast("Choose a valid National ID PDF no larger than 1.5 MB.", "error");
        return;
    }
    const password = document.getElementById("registrationPassword").value;
    const passwordConfirm = document.getElementById("registrationPasswordConfirm").value;
    if (!isStrongPassword(password)) {
        showToast("Password must be at least 8 characters and include uppercase and lowercase letters, a number, and a symbol.", "error");
        return;
    }
    if (password !== passwordConfirm) {
        showToast("Passwords do not match.", "error");
        return;
    }

    const addressParts = {
        province: document.getElementById("registrationProvince").value.trim(),
        district: document.getElementById("registrationDistrict").value.trim(),
        sector: document.getElementById("registrationSector").value.trim(),
        cell: document.getElementById("registrationCell").value.trim(),
        village: document.getElementById("registrationVillage").value.trim()
    };
    const profile = {
        name: document.getElementById("registrationName").value.trim(),
        image: "",
        nationalId: "",
        nationalIdName: nationalId ? nationalId.name : "",
        phone: document.getElementById("registrationPhone").value.trim(),
        email: document.getElementById("registrationEmail").value.trim(),
        fatherName: document.getElementById("registrationFatherName").value.trim(),
        fatherPhone: document.getElementById("registrationFatherPhone").value.trim(),
        motherName: document.getElementById("registrationMotherName").value.trim(),
        motherPhone: document.getElementById("registrationMotherPhone").value.trim(),
        gender: document.getElementById("registrationGender").value,
        addressParts,
        username: document.getElementById("registrationUsername").value.trim()
    };

    if (!profile.name || !profile.phone || !profile.fatherName || !profile.fatherPhone ||
        !profile.motherName || !profile.motherPhone || !profile.username ||
        Object.values(addressParts).some(part => !part)) {
        showToast("Please complete all required fields.", "error");
        return;
    }

    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
        const [imageData, nationalIdData] = await Promise.all([
            readFileAsDataUrl(image),
            readFileAsDataUrl(nationalId)
        ]);
        profile.image = imageData;
        profile.nationalId = nationalIdData;

        await window.backendRequest("auth/register", {
            method: "POST",
            body: { profile, password }
        });
        closeRegistrationModal();
        showToast("Your account request was sent to IT for approval.", "success");
    } catch (error) {
        showToast(error.message || "The account request could not be submitted.", "error");
    } finally {
        submitButton.disabled = false;
    }
});


function openForgotPasswordModal(username = "") {

    const modal =
        document.getElementById("forgotPasswordModal");

    if (modal) {
        modal.classList.remove("hidden");

        const usernameInput = document.getElementById("forgotUsername");
        if (usernameInput)
            usernameInput.value = username;
    }

}


function closeForgotPasswordModal() {

    const modal =
        document.getElementById("forgotPasswordModal");

    if (modal)
        modal.classList.add("hidden");

    const form =
        document.getElementById("forgotPasswordForm");

    if (form)
        form.reset();

}

document.getElementById("forgotPasswordForm").addEventListener("submit", async function (event) {
    event.preventDefault();

    const form = event.currentTarget;
    const submitButton = form.querySelector('button[type="submit"]');
    const username = document.getElementById("forgotUsername").value.trim();
    submitButton.disabled = true;

    try {
        await window.backendRequest("auth/password-reset-request", {
            method: "POST",
            body: { username }
        });
        closeForgotPasswordModal();
        showToast("If the username belongs to an active account, a password-reset request has been sent to IT for review.", "success");
    } catch (error) {
        showToast(error.message || "The password-reset request could not be submitted.", "error");
    } finally {
        submitButton.disabled = false;
    }
});


/* =========================================================
   START APPLICATION
========================================================= */

function updateDashboardWelcome() {

    const welcomeTextElement =
        document.getElementById("dashboardWelcomeText");

    if (!welcomeTextElement)
        return;

    welcomeTextElement.textContent =
        currentUser && currentUser.name
            ? currentUser.name
            : "Welcome";

}


function startApplication() {

    document
        .getElementById("loginPage")
        .classList.add("hidden");


    document
        .getElementById("application")
        .classList.remove("hidden");


    document
        .getElementById("sidebarUserName")
        .textContent =
        currentUser.name;


    document
        .getElementById("topUsername")
        .textContent =
        currentUser.name;


    document
        .getElementById("sidebarUserRole")
        .textContent =
        getRoleName(currentUser.role);


    const sidebarProfileImage =
        document.getElementById("sidebarProfileImage");

    sidebarProfileImage.src =
        safeImageSrc(currentUser.image);

    sidebarProfileImage.classList.remove("hidden");


    updateDashboardWelcome();
    updateBusinessDisplay();

    buildMenu();

    updateDashboard();

    showPage("dashboardPage");

    updateDateTime();

    setupInactivityTimeout();

    if (!currentUser.email) {
        openProfileModal();
        showToast("Add your email address: your sign-in codes are sent there.", "warning");
    }

}


/* =========================================================
   ROLE NAME
========================================================= */

function getRoleName(role) {

    const roles = {

        OWNER: "Business Owner",

        STOCK: "Stock Manager",

        CASHIER: "Cashier",
        WAITER: "Waiter",

        JIBU: "JIBU",

        IT: "IT System Manager"

    };

    return roles[role] || role;

}


function getCashierInventoryKey(username, name) {

    if (username)
        return username;

    const cashier = workers.find(worker =>
        worker.name === name && worker.role === "CASHIER"
    );

    return cashier ? cashier.username : name;
}


function getCashierInventory(username = currentUser?.username, name = currentUser?.name) {

    const key = getCashierInventoryKey(username, name);

    if (!key)
        return [];

    if (!Array.isArray(cashierInventories[key]))
        cashierInventories[key] = [];

    return cashierInventories[key];
}


function migrateLegacyCashierInventory() {

    const migrationKey = "bar_cashier_inventory_migrated";

    if (localStorage.getItem(migrationKey))
        return;

    stockRequests
        .filter(request => request.status === "APPROVED")
        .forEach(request => {
            const key = getCashierInventoryKey(
                request.requestedByUsername,
                request.requestedBy
            );
            const product = products.find(item => item.id === request.productId);

            if (!key || !product)
                return;

            if (!Array.isArray(cashierInventories[key]))
                cashierInventories[key] = [];

            let cashierProduct = cashierInventories[key].find(item => item.id === product.id);

            if (!cashierProduct) {
                cashierProduct = {
                    id: product.id,
                    name: request.productName || product.name,
                    category: product.category,
                    price: request.unitPrice || product.price,
                    quantity: 0
                };
                cashierInventories[key].push(cashierProduct);
            }

            cashierProduct.quantity += Number(request.quantity) || 0;
        });

    const soldByCashier = new Map();

    sales.forEach(sale => {
        const key = getCashierInventoryKey(sale.cashierUsername, sale.cashier);

        (sale.items || []).forEach(item => {
            const inventoryKey = `${key}:${item.productId}`;
            soldByCashier.set(
                inventoryKey,
                (soldByCashier.get(inventoryKey) || 0) + (Number(item.quantity) || 0)
            );
        });
    });

    Object.entries(cashierInventories).forEach(([key, inventory]) => {
        inventory.forEach(item => {
            const inventoryKey = `${key}:${item.id}`;
            item.quantity = Math.max(
                0,
                item.quantity - (soldByCashier.get(inventoryKey) || 0)
            );
        });
    });

    products.forEach(product => {
        const transferredQuantity = Object.values(cashierInventories)
            .flat()
            .filter(item => item.id === product.id)
            .reduce((total, item) => total + item.quantity, 0);

        product.quantity = Math.max(0, product.quantity - transferredQuantity);
    });

    saveAllData();
    localStorage.setItem(migrationKey, "true");
}


/* =========================================================
   MENU
========================================================= */

function buildMenu() {

    const menu =
        document.getElementById("menu");

    menu.innerHTML = "";


    addMenuItem(
        menu,
        "📊 Dashboard",
        "dashboardPage"
    );


    /* OWNER */

    if (currentUser.role === "OWNER") {

        addMenuItem(
            menu,
            "📦 Stock Table",
            "ownerStockPage"
        );

        addMenuItem(
            menu,
            "📥 Stock Requests",
            "ownerStockRequestsPage"
        );

        addMenuItem(
            menu,
            "💰 Product Profit Reports",
            "ownerStockProfitReportsPage"
        );

        addMenuItem(
            menu,
            "🧾 Purchased Receipts",
            "ownerPurchasedReceiptsPage"
        );

        addMenuItem(
            menu,
            "👥 Workers",
            "workersPage"
        );

        addMenuItem(
            menu,
            "📅 Daily Activities",
            "activitiesPage"
        );

        addMenuItem(
            menu,
            "Account Reports",
            "managedAccountReportsPage"
        );

        addMenuItem(
            menu,
            "Business Startup Capital",
            "ownerCapitalPage"
        );

    }

    if (currentUser.role === "WAITER") {
        addMenuItem(menu, "📝 New Client Order", "waiterOrderPage");
        addMenuItem(menu, "📋 My Orders", "waiterOrdersPage");
        addMenuItem(menu, "🧾 Print Receipt", "receiptPage");
    }

    if (currentUser.role === "CASHIER") {
        addMenuItem(menu, "🧾 Waiter Orders", "cashierOrdersPage");
    }


    /* STOCK MANAGER */

    if (currentUser.role === "STOCK") {

        addMenuItem(
            menu,
            "📦 Stock Management",
            "stockPage"
        );

        addMenuItem(
            menu,
            "💰 Product Profit Calculator",
            "stockProfitPage"
        );

        addMenuItem(
            menu,
            "📥 Requested Stock",
            "stockRequestsPage"
        );

        addMenuItem(
            menu,
            "Startup Materials",
            "startupMaterialsManagerPage"
        );

        addMenuItem(
            menu,
            "Startup Capital Evaluation",
            "startupCapitalPage"
        );

    }


    /* CASHIER */

    if (currentUser.role === "CASHIER") {

        addMenuItem(
            menu,
            "🛒 Sales",
            "salesPage"
        );

        addMenuItem(
            menu,
            "📊 Stock Status",
            "stockStatusPage"
        );

        addMenuItem(
            menu,
            "🧾 Receipt",
            "receiptPage"
        );

        addMenuItem(
            menu,
            "📥 Request Stock",
            "cashierStockRequestPage"
        );

        addMenuItem(
            menu,
            "My Stock",
            "cashierStockPage"
        );

        addMenuItem(
            menu,
            "Daily Sales & Requests",
            "cashierDailyPage"
        );

        addMenuItem(
            menu,
            "Business Startup Materials",
            "cashierStartupMaterialsPage"
        );

        addMenuItem(
            menu,
            "Startup Capital Evaluation",
            "startupCapitalPage"
        );

    }


    if (currentUser.role === "JIBU") {

        addMenuItem(
            menu,
            "Sales",
            "salesPage"
        );

        addMenuItem(
            menu,
            "My Stock",
            "cashierStockPage"
        );

        addMenuItem(
            menu,
            "Request Stock",
            "cashierStockRequestPage"
        );

        addMenuItem(
            menu,
            "Business Startup Materials",
            "jibuStartupMaterialsPage"
        );

        addMenuItem(
            menu,
            "Startup Capital Evaluation",
            "startupCapitalPage"
        );

    }


    /* IT */

    if (currentUser.role === "IT") {

        addMenuItem(
            menu,
            "👥 All Users",
            "usersPage"
        );

        addMenuItem(
            menu,
            "📅 Staff Activity",
            "activitiesPage"
        );

        addMenuItem(
            menu,
            "⚙️ Business & Receipt Settings",
            "settingsPage"
        );

    }

    if (managedBusinessAccountRoles.includes(currentUser.role)) {
        if (currentUser.role === "AGENCY BANKING") {
            addMenuItem(
                menu,
                "Bank Accounts",
                "agencyBanksPage"
            );
        }

        if (ownProductShopRoles.includes(currentUser.role)) {
            addMenuItem(menu, "Sales", "salesPage");
            addMenuItem(menu, "Stock Status", "stockStatusPage");
            addMenuItem(menu, "My Stock", "cashierStockPage");
            addMenuItem(menu, "Daily Sales & Requests", "cashierDailyPage");
            addMenuItem(menu, "Request Stock", "cashierStockRequestPage");
        }

        addMenuItem(
            menu,
            currentUser.role === "AGENCY BANKING" ? "LPBG Daily Income Record" : "Daily Business Report",
            currentUser.role === "AGENCY BANKING" ? "agencyBankDailyReportPage" : "businessDailyReportPage"
        );

        addMenuItem(
            menu,
            "Startup Capital Evaluation",
            "startupCapitalPage"
        );
    }

    if (["OWNER", "IT"].includes(currentUser.role) ||
        (salesInventoryRoles.includes(currentUser.role) && window.appConfig?.payments?.enabled))
        addMenuItem(menu, "📱 Mobile Money", "paymentsPage");

    addMenuItem(menu, "👤 My Profile", "profilePage");
    addMenuItem(menu, "🔐 Security", "securityPage");

}


function addMenuItem(
    menu,
    text,
    page
) {

    if (currentUser.role === "AGENCY BANKING" &&
        ["cashierStockPage", "cashierStockRequestPage"].includes(page))
        return;

    const button =
        document.createElement("button");

    button.textContent = text;

    button.onclick = function () {

        showPage(page);

    };

    menu.appendChild(button);

}


/* =========================================================
   SHOW PAGE
========================================================= */

function showPage(pageId) {

    if (pageId === "stockPage" && (!currentUser || currentUser.role !== "STOCK"))
        return;

    if (pageId === "stockProfitPage" && (!currentUser || currentUser.role !== "STOCK"))
        return;

    if (pageId === "ownerStockProfitReportsPage" && (!currentUser || currentUser.role !== "OWNER"))
        return;

    if (pageId === "ownerPurchasedReceiptsPage" && (!currentUser || currentUser.role !== "OWNER"))
        return;

    if (pageId === "ownerStockRequestsPage" && (!currentUser || currentUser.role !== "OWNER"))
        return;

    if (pageId === "stockRequestsPage" && (!currentUser || currentUser.role !== "STOCK"))
        return;

    if (pageId === "salesPage" && (!currentUser || !salesInventoryRoles.includes(currentUser.role)))
        return;

    if (["waiterOrderPage", "waiterOrdersPage"].includes(pageId) &&
        (!currentUser || currentUser.role !== "WAITER"))
        return;

    if (pageId === "cashierOrdersPage" && (!currentUser || currentUser.role !== "CASHIER"))
        return;

    if (pageId === "receiptPage" &&
        (!currentUser ||
            ownProductShopRoles.includes(currentUser.role) ||
            ![...salesInventoryRoles, "WAITER"].includes(currentUser.role)))
        return;

    if (pageId === "cashierStockPage" &&
        (!currentUser || !stockInventoryRoles.includes(currentUser.role)))
        return;

    if (pageId === "cashierStockRequestPage" &&
        (!currentUser || !stockRequestRoles.includes(currentUser.role)))
        return;

    if (pageId === "cashierDailyPage" &&
        (!currentUser || !salesInventoryRoles.includes(currentUser.role)))
        return;

    if (pageId === "settingsPage" && (!currentUser || currentUser.role !== "IT")) {
        showToast("Only the IT System Manager can edit business and receipt settings.", "error");
        return;
    }

    if (pageId === "managedAccountReportsPage" && (!currentUser || currentUser.role !== "OWNER"))
        return;

    if (pageId === "businessDailyReportPage" && (!currentUser || !managedBusinessAccountRoles.includes(currentUser.role)))
        return;

    if (pageId === "agencyBankDailyReportPage" && (!currentUser || currentUser.role !== "AGENCY BANKING"))
        return;

    if (pageId === "agencyBanksPage" && (!currentUser || currentUser.role !== "AGENCY BANKING"))
        return;

    if (pageId === "profilePage" && !currentUser)
        return;

    if (pageId === "profilePage") {
        openProfileModal();
        return;
    }

    if (pageId === "securityPage") {
        if (currentUser)
            openSecurityModal();
        return;
    }

    if (pageId === "paymentsPage" &&
        (!currentUser || !["OWNER", "IT", ...salesInventoryRoles].includes(currentUser.role)))
        return;

    if (pageId === "jibuStartupMaterialsPage" && (!currentUser || currentUser.role !== "JIBU"))
        return;

    if (pageId === "cashierStartupMaterialsPage" && (!currentUser || currentUser.role !== "CASHIER"))
        return;

    if (pageId === "startupMaterialsManagerPage" && (!currentUser || currentUser.role !== "STOCK"))
        return;

    if (pageId === "startupCapitalPage" && (!currentUser || !["CASHIER", "STOCK", "JIBU", ...managedBusinessAccountRoles].includes(currentUser.role)))
        return;

    if (pageId === "ownerCapitalPage" && (!currentUser || currentUser.role !== "OWNER"))
        return;

    document
        .querySelectorAll(".page")
        .forEach(page => {

            page.classList.add("hidden");

        });


    const page =
        document.getElementById(pageId);

    if (page) {

        page.classList.remove("hidden");

    }


    const titles = {

        dashboardPage:
            "Dashboard",

        ownerStockPage:
            "Stock Table",

        workersPage:
            "Business Workers",

        stockPage:
            "Stock Management",

        stockProfitPage:
            "Product Profit Calculator",

        ownerStockProfitReportsPage:
            "Product Profit Reports",

        ownerStockRequestsPage:
            "Stock Requests",

        ownerPurchasedReceiptsPage:
            "Purchased Receipts",

        stockStatusPage:
            "Stock Status",

        salesPage:
            "Sales",

        receiptPage:
            "Client Receipt",

        waiterOrderPage:
            "New Purchase Order",

        waiterOrdersPage:
            "My Purchase Orders",

        cashierOrdersPage:
            "Waiter Purchase Orders",

        usersPage:
            "System Users",

        settingsPage:
            "Business & Receipt Settings",

        cashierStockRequestPage:
            "Request Stock",

        cashierStockPage:
            "My Stock",

        cashierDailyPage:
            "Daily Sales & Requests",

        jibuStartupMaterialsPage:
            "Business Startup Materials",

        cashierStartupMaterialsPage:
            "Business Startup Materials",

        startupMaterialsManagerPage:
            "Startup Materials Inventory",

        stockRequestsPage:
            "Requested Stock",

        activitiesPage:
            "Daily Activities",

        managedAccountReportsPage:
            "Managed Account Reports",

        businessDailyReportPage:
            "Daily Business Report",

        agencyBankDailyReportPage:
            "LPBG Daily Income Record",

        agencyBanksPage:
            "Bank Accounts",

        ownerCapitalPage:
            "Business Startup Capital",

        startupCapitalPage:
            "Startup Capital Evaluation",

        paymentsPage:
            "Mobile Money Payments"

    };


    document
        .getElementById("pageTitle")
        .textContent =
        titles[pageId] || "Dashboard";


    /* Refresh relevant data */

    if (pageId === "ownerStockPage")
        renderOwnerStock();

    if (pageId === "ownerStockRequestsPage")
        renderOwnerStockRequests();

    if (pageId === "workersPage")
        renderWorkers();

    if (pageId === "stockPage")
        renderStock();

    if (pageId === "stockProfitPage")
        renderStockProfitCalculator();

    if (pageId === "ownerStockProfitReportsPage")
        renderStockProfitReports();

    if (pageId === "ownerPurchasedReceiptsPage")
        renderOwnerPurchasedReceipts();

    if (pageId === "stockStatusPage")
        renderStockStatus();

    if (pageId === "salesPage") {
        loadCashierProducts();
        setupPaymentMethodUi();
    }

    if (pageId === "paymentsPage")
        renderPaymentsPage();

    if (pageId === "waiterOrderPage")
        loadWaiterProducts();

    if (pageId === "waiterOrdersPage")
        renderWaiterOrders();

    if (pageId === "cashierOrdersPage")
        renderCashierOrders();

    if (pageId === "usersPage") {
        renderUsers();
        renderLoginAudit();
    }

    if (pageId === "settingsPage")
        loadBusinessSettings();

    if (pageId === "cashierStockRequestPage") {
        if (!currentUser || !stockRequestRoles.includes(currentUser.role))
            return;
        const reviewer = ownerRoutedStockRequestRoles.includes(currentUser.role)
            ? "The Business Owner"
            : "the Stock Manager";
        document.querySelector("#cashierStockRequestPage .stock-request-page-header p")
            .textContent = `Choose the products and quantities you need. ${reviewer} will review each item.`;
        document.querySelector("#cashierStockRequestPage #myRequestsTitle + p")
            .textContent = `Track review status and approvals from ${reviewer}.`;
        loadCashierRequestProducts();
        renderMyStockRequests();
    }

    if (pageId === "cashierStockPage") {
        if (!currentUser || !stockInventoryRoles.includes(currentUser.role))
            return;
        renderCashierStock();
        renderMyStockRequests();
    }

    if (pageId === "cashierDailyPage") {
        if (!currentUser || !salesInventoryRoles.includes(currentUser.role))
            return;
        renderCashierDailyActivity();
    }

    if (pageId === "stockRequestsPage" && currentUser?.role === "STOCK")
        renderStockRequests();

    if (pageId === "ownerStockRequestsPage" && currentUser?.role === "OWNER")
        renderOwnerStockRequests();

    if (pageId === "jibuStartupMaterialsPage")
        renderJibuStartupMaterials();

    if (pageId === "cashierStartupMaterialsPage")
        renderCashierStartupMaterials();

    if (pageId === "startupMaterialsManagerPage")
        loadStartupMaterialsManager();

    if (pageId === "startupCapitalPage")
        loadStartupCapitalEvaluation();

    if (pageId === "ownerCapitalPage")
        loadOwnerCapitalPage();

    if (pageId === "activitiesPage")
        renderDailyActivities();

    if (pageId === "managedAccountReportsPage")
        renderManagedAccountReports();

    if (pageId === "businessDailyReportPage")
        loadBusinessDailyReportPage();

    if (pageId === "agencyBankDailyReportPage")
        loadAgencyBankDailyReportPage();

    if (pageId === "agencyBanksPage")
        renderAgencyBanks();

}


/* =========================================================
   PERSONAL PROFILE
========================================================= */

function getProfileAddressParts(account) {
    if (account.addressParts)
        return account.addressParts;

    const values = (account.address || "").split(",").map(value => value.trim());
    return {
        province: values[0] || "",
        district: values[1] || "",
        sector: values[2] || "",
        cell: values[3] || "",
        village: values.slice(4).join(", ")
    };
}

function openProfileModal() {
    if (!currentUser)
        return;

    const account = workers.find(worker =>
        worker.username === currentUser.username
    ) || defaultUsers.find(user =>
        user.username === currentUser.username
    ) || currentUser;
    const addressParts = getProfileAddressParts(account);

    document.getElementById("profileName").value = account.name || "";
    document.getElementById("profilePhone").value = account.phone || "";
    document.getElementById("profileEmail").value = account.email || "";
    resetProfileEmailCode();
    document.getElementById("profileUsername").value = account.username || "";
    document.getElementById("profileProvince").value = addressParts.province || "";
    document.getElementById("profileDistrict").value = addressParts.district || "";
    document.getElementById("profileSector").value = addressParts.sector || "";
    document.getElementById("profileCell").value = addressParts.cell || "";
    document.getElementById("profileVillage").value = addressParts.village || "";
    document.getElementById("profileImage").value = "";

    const preview = document.getElementById("profileAccountPreview");
    preview.src = safeImageSrc(account.image);
    document.getElementById("profileModal").classList.remove("hidden");
}

function closeProfileModal() {
    document.getElementById("profileModal").classList.add("hidden");
    document.getElementById("profileForm").reset();
    resetProfileEmailCode();
}

/* A new email address is confirmed with a code sent to it before it is saved. */
let profileEmailCodeFor = "";

function resetProfileEmailCode() {
    profileEmailCodeFor = "";
    document.getElementById("profileEmailCode").value = "";
    document.getElementById("profileEmailCodeRow").classList.add("hidden");
}

async function sendProfileEmailCode() {
    const email = document.getElementById("profileEmail").value.trim().toLowerCase();
    const button = document.getElementById("profileEmailResend");
    setButtonLoading(button, true, "Sending…");
    try {
        const result = await window.backendRequest("auth/profile/email-code", { method: "POST", body: { email } });
        profileEmailCodeFor = email;
        document.getElementById("profileEmailCodeHint").textContent =
            `We sent a 6-digit code to ${result.destination}. Enter it, then save. Check your spam folder if it does not arrive.`;
        document.getElementById("profileEmailCodeRow").classList.remove("hidden");
        document.getElementById("profileEmailCode").focus();
        return true;
    } catch (error) {
        showToast(error.message, "error");
        return false;
    } finally {
        setButtonLoading(button, false);
    }
}

document.getElementById("profileEmail").addEventListener("input", function () {
    if (profileEmailCodeFor && this.value.trim().toLowerCase() !== profileEmailCodeFor)
        resetProfileEmailCode();
});

document.getElementById("profileImage").addEventListener("change", function () {
    const file = this.files[0];
    if (!file)
        return;

    if (file.type !== "image/jpeg") {
        showToast("Only JPG/JPEG images are allowed.", "error");
        this.value = "";
        return;
    }

    const reader = new FileReader();
    reader.onload = event => {
        document.getElementById("profileAccountPreview").src = event.target.result;
    };
    reader.readAsDataURL(file);
});

document.getElementById("profileForm").addEventListener("submit", async function (event) {
    event.preventDefault();

    if (!currentUser)
        return;

    const phone = document.getElementById("profilePhone").value.trim();
    const email = document.getElementById("profileEmail").value.trim();

    if (!phone) {
        showToast("Please enter your phone number.", "error");
        return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        showToast("Enter a valid email address. Your sign-in codes are sent there.", "error");
        return;
    }

    const emailChanged = email.toLowerCase() !== String(currentUser.email || "").toLowerCase();
    const emailCode = document.getElementById("profileEmailCode").value.replace(/\s+/g, "");
    if (emailChanged && profileEmailCodeFor !== email.toLowerCase()) {
        await sendProfileEmailCode();
        return;
    }
    if (emailChanged && !/^[0-9]{6}$/.test(emailCode)) {
        showToast("Enter the 6-digit code we emailed to your new address.", "error");
        return;
    }

    const addressParts = {
        province: document.getElementById("profileProvince").value.trim(),
        district: document.getElementById("profileDistrict").value.trim(),
        sector: document.getElementById("profileSector").value.trim(),
        cell: document.getElementById("profileCell").value.trim(),
        village: document.getElementById("profileVillage").value.trim()
    };
    const address = Object.values(addressParts).filter(Boolean).join(", ");
    const image = document.getElementById("profileImage").files[0];
    const submitButton = this.querySelector("button[type='submit']");

    setButtonLoading(submitButton, true, "Saving…");
    try {
        const body = { phone, email, address, addressParts };
        if (emailChanged)
            body.emailCode = emailCode;
        if (image)
            body.image = await readFileAsDataUrl(image);

        const updatedAccount = await window.backendRequest("auth/profile", {
            method: "PUT",
            body
        });

        const worker = workers.find(item => item.username === currentUser.username);
        if (worker)
            Object.assign(worker, updatedAccount.user);
        currentUser = updatedAccount.user;
        localStorage.setItem("bar_current_user", JSON.stringify(currentUser));
        document.getElementById("sidebarProfileImage").src = safeImageSrc(currentUser.image);
        updateDashboardWelcome();
        closeProfileModal();
        showToast(emailChanged ? "Your profile and new email address were saved." : "Your profile was updated.");
    } catch (error) {
        showToast(error.message || "The profile could not be updated. Please try again.", "error");
    } finally {
        setButtonLoading(submitButton, false);
    }
});


/* =========================================================
   WORKER PROFILE MODAL
========================================================= */

function openWorkerModal() {
    if (!currentUser || currentUser.role !== "IT") {
        showToast("Only the IT System Manager can create user accounts.", "error");
        return;
    }

    updateCapitalContractRequirement();
    document
        .getElementById("workerModal")
        .classList.remove("hidden");

}

function updateCapitalContractRequirement() {
    const role = document.getElementById("workerRole").value;
    const owner = role === "BUSINESS OWNER";
    const required = role !== "IT" && !owner;

    document.getElementById("workerCapitalContract").required = required;
    document.getElementById("workerCapitalContractLabel").textContent =
        `Capital Contract PDF${required ? " *" : " (optional)"}`;
    document.getElementById("workerNationalId").required = !owner;
    document.getElementById("workerNationalIdLabel").textContent =
        `National ID PDF${owner ? " (optional)" : " *"}`;
}

document
    .getElementById("workerRole")
    .addEventListener("change", updateCapitalContractRequirement);


function closeWorkerModal() {

    document
        .getElementById("workerModal")
        .classList.add("hidden");

    document
        .getElementById("workerForm")
        .reset();

    updateCapitalContractRequirement();

    document
        .getElementById("profilePreview")
        .src =
        AVATAR_PLACEHOLDER;

}


/* =========================================================
   PROFILE IMAGE VALIDATION
========================================================= */

document
    .getElementById("workerImage")
    .addEventListener(
        "change",
        function (event) {

            const file =
                event.target.files[0];

            if (!file)
                return;


            const allowed = [
                "image/jpeg"
            ];


            if (!allowed.includes(file.type)) {

                showToast(
                    "Only JPG/JPEG images are allowed.", "error");

                event.target.value = "";

                return;

            }


            const reader =
                new FileReader();


            reader.onload =
                function (e) {

                    document
                        .getElementById(
                            "profilePreview"
                        )
                        .src =
                        e.target.result;

                };


            reader.readAsDataURL(file);

        }
    );


/* =========================================================
   CREATE WORKER
========================================================= */

document
    .getElementById("workerForm")
    .addEventListener(
        "submit",
        async function (event) {
            event.preventDefault();

            if (!currentUser || currentUser.role !== "IT") {
                showToast("Only the IT System Manager can create user accounts.", "error");
                return;
            }

            const image = document.getElementById("workerImage").files[0];
            const nationalId = document.getElementById("workerNationalId").files[0];
            const capitalContract = document.getElementById("workerCapitalContract").files[0];
            const role = document.getElementById("workerRole").value;
            const businessOwner = role === "BUSINESS OWNER";
            const capitalContractRequired = role !== "IT" && role !== "BUSINESS OWNER";
            if (!image) {
                showToast("Profile image is required.", "error");
                return;
            }

            if (image.type !== "image/jpeg") {
                showToast("Only JPG/JPEG images are allowed.", "error");
                return;
            }

            if (!businessOwner && !nationalId) {
                showToast("National ID PDF is required.", "error");
                return;
            }

            if (nationalId && nationalId.type !== "application/pdf") {
                showToast("Only PDF files are allowed for the national ID.", "error");
                return;
            }

            if (capitalContractRequired && !capitalContract) {
                showToast("Capital contract PDF is required.", "error");
                return;
            }

            if (capitalContract && capitalContract.type !== "application/pdf") {
                showToast("Only PDF files are allowed for the capital contract.", "error");
                return;
            }

            if (image.size > 1200000 ||
                (nationalId && nationalId.size > 1500000) ||
                (capitalContract && capitalContract.size > 1500000)) {
                showToast("Profile images must be at most 1.2 MB and PDF documents at most 1.5 MB each.", "error");
                return;
            }

            const password = document.getElementById("workerPassword").value;
            const passwordConfirm = document.getElementById("workerPasswordConfirm").value;

            if (!isStrongPassword(password)) {
                showToast("Password must be at least 8 characters and include uppercase and lowercase letters, a number, and a symbol.", "error");
                return;
            }

            if (password !== passwordConfirm) {
                showToast("Passwords do not match.", "error");
                return;
            }

            const addressParts = {
                province: document.getElementById("workerProvince").value.trim(),
                district: document.getElementById("workerDistrict").value.trim(),
                sector: document.getElementById("workerSector").value.trim(),
                cell: document.getElementById("workerCell").value.trim(),
                village: document.getElementById("workerVillage").value.trim()
            };
            const address = Object.values(addressParts).filter(Boolean).join(", ");
            const name = document.getElementById("workerName").value.trim();
            const phone = document.getElementById("workerPhone").value.trim();
            const email = document.getElementById("workerEmail").value.trim();
            const username = document.getElementById("workerUsername").value.trim();
            const fatherName = document.getElementById("workerFatherName").value.trim();
            const fatherPhone = document.getElementById("workerFatherPhone").value.trim();
            const motherName = document.getElementById("workerMotherName").value.trim();
            const motherPhone = document.getElementById("workerMotherPhone").value.trim();
            const gender = document.getElementById("workerGender").value;

            if (!name || !phone || !address || !username || !role ||
                !fatherName || !fatherPhone || !motherName || !motherPhone || !gender) {
                showToast("Please complete all required fields.", "error");
                return;
            }

            const normalizedUsername = username.toLowerCase();
            const exists =
                workers.some(worker => worker.username && worker.username.toLowerCase() === normalizedUsername) ||
                defaultUsers.some(user => user.username && user.username.toLowerCase() === normalizedUsername);

            if (exists) {
                showToast("Username already exists.", "error");
                return;
            }

            try {
                const [imageData, nationalIdData] = await Promise.all([
                    readFileAsDataUrl(image),
                    nationalId ? readFileAsDataUrl(nationalId) : ""
                ]);
                const capitalContractData = capitalContract
                    ? await readFileAsDataUrl(capitalContract)
                    : "";
                const worker = {
                    image: imageData,
                    nationalId: nationalIdData,
                    nationalIdName: nationalId ? nationalId.name : "",
                    capitalContract: capitalContractData,
                    capitalContractName: capitalContract ? capitalContract.name : "",
                    name,
                    phone,
                    email,
                    fatherName,
                    fatherPhone,
                    motherName,
                    motherPhone,
                    gender,
                    address,
                    addressParts,
                    username,
                    role
                };

                const result = await window.backendRequest("users", {
                    method: "POST",
                    body: { profile: worker, password }
                });
                workers.push(result.user);
                saveAllData();
                closeWorkerModal();
                renderWorkers();
                renderUsers();
                updateDashboard();
                showToast("User account created successfully.", "success");
            } catch (error) {
                showToast(error.message || "The profile files could not be read. Please try again.", "error");
            }
        }
    );

function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result !== "string") {
                reject(new Error(`Could not read ${file.name}.`));
                return;
            }
            resolve(reader.result);
        };
        reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
        reader.readAsDataURL(file);
    });
}


/* =========================================================
   WORKERS PAGE
========================================================= */

function getWorkerAddressText(worker) {
    if (worker.addressParts) {
        const addressParts = worker.addressParts;
        const values = [
            addressParts.province,
            addressParts.district,
            addressParts.sector,
            addressParts.cell,
            addressParts.village
        ].filter(Boolean);

        if (values.length) {
            return values.join(", ");
        }
    }

    return worker.address || "-";
}

function openWorkerDetailModal(worker) {
    const modal = document.getElementById("workerDetailModal");
    const content = document.getElementById("workerDetailContent");

    if (!modal || !content)
        return;

    const isOwner = currentUser && currentUser.role === "OWNER";
    const displayUsername = !isOwner;

    content.innerHTML = `
        <div class="worker-detail-header">
            <img src="${safe(safeImageSrc(worker.image))}" alt="${safe(worker.name)} photo">
            <div>
                <h3>${safe(worker.name)}</h3>
                <span class="role-label">${safe(worker.role)}</span>
            </div>
        </div>

        <div class="worker-detail-grid">
            <p><b>Full Names:</b> ${safe(worker.name)}</p>
            <p><b>Role:</b> ${safe(worker.role)}</p>
            <p><b>Contact Number:</b> ${safe(worker.phone)}</p>
            <p><b>Father:</b> ${safe(worker.fatherName || "-")} (${safe(worker.fatherPhone || "-")})</p>
            <p><b>Mother:</b> ${safe(worker.motherName || "-")} (${safe(worker.motherPhone || "-")})</p>
            <p><b>Gender:</b> ${safe(worker.gender || "-")}</p>
            <p><b>Address:</b> ${safe(getWorkerAddressText(worker))}</p>
            <p><b>Province:</b> ${safe(worker.addressParts?.province || "-")}</p>
            <p><b>District:</b> ${safe(worker.addressParts?.district || "-")}</p>
            <p><b>Sector:</b> ${safe(worker.addressParts?.sector || "-")}</p>
            <p><b>Cell:</b> ${safe(worker.addressParts?.cell || "-")}</p>
            <p><b>Village:</b> ${safe(worker.addressParts?.village || "-")}</p>
            <p><b>Username:</b> ${displayUsername ? safe(worker.username || "-") : "Hidden for owner privacy"}</p>
            <p><b>Password:</b> ${displayUsername ? "********" : "Hidden for owner privacy"}</p>
            <p><b>National ID:</b> ${safePdfHref(worker.nationalId) ? `<a href="#" data-pdf="${safe(worker.nationalId)}">View PDF</a>` : "No PDF uploaded"}</p>
            <p><b>Capital Contract:</b> ${safePdfHref(worker.capitalContract) ? `<a href="#" data-pdf="${safe(worker.capitalContract)}">View PDF</a>` : "No PDF uploaded"}</p>
        </div>
    `;

    modal.classList.remove("hidden");
}

function closeWorkerDetailModal() {
    const modal = document.getElementById("workerDetailModal");
    if (modal)
        modal.classList.add("hidden");
}

function renderWorkers() {

    const grid =
        document.getElementById(
            "workersGrid"
        );

    if (!grid)
        return;

    const addButton = document.getElementById("workerAddButton");
    if (addButton)
        addButton.classList.toggle("hidden", !currentUser || currentUser.role !== "IT");

    grid.innerHTML = "";


    if (workers.length === 0) {

        grid.innerHTML =
            "<p>No workers found.</p>";

        return;

    }


    workers.forEach(worker => {

        const card =
            document.createElement("div");

        card.className =
            "worker-card";
        card.title = "View worker profile";

        card.innerHTML = `

            <img
                src="${safe(safeImageSrc(worker.image))}"
                alt="Worker"
            >

            <h3>
                ${safe(worker.name)}
            </h3>

            <span class="role-label">
                ${safe(worker.role)}
            </span>

            <div class="worker-information">

                <p>
                    <b>📍 Address:</b>
                    ${safe(getWorkerAddressText(worker))}
                </p>

                <p>
                    <b>📞 Phone:</b>
                    ${safe(worker.phone)}
                </p>

            </div>

            ${isProtectedAccount(worker) ? "" : `
                <button
                    class="delete-button"
                    type="button"
                >
                    Remove Worker
                </button>
            `}

        `;

        card.addEventListener("click", (event) => {
            if (event.target.closest("button")) {
                event.stopPropagation();
                return;
            }
            openWorkerDetailModal(worker);
        });

        const deleteButton = card.querySelector(".delete-button");
        if (deleteButton) {
            deleteButton.addEventListener("click", (event) => {
                event.stopPropagation();
                deleteWorker(worker.id);
            });
        }

        grid.appendChild(card);

    });

}


/* =========================================================
   DELETE WORKER
========================================================= */

function isProtectedAccount(account) {
    return ["BUSINESS OWNER", "OWNER", "IT", "IT SYSTEM MANAGER"].includes(account.role);
}

async function deleteWorker(id) {

    const worker = workers.find(item => item.id === id);

    if (!worker)
        return;

    if (isProtectedAccount(worker)) {
        showToast("Business Owner and IT accounts cannot be deleted.", "error");
        return;
    }

    if (!(await confirmDialog(`Permanently delete ${worker.name}'s account and related security data, requests, startup materials, and personal stock? Remaining stock will return to Stock Manager inventory. Sales and daily reports will be retained with the account holder anonymized.`, { title: "Delete account?", confirmLabel: "Delete account", danger: true })))
        return;

    try {
        await window.backendRequest(`users/${encodeURIComponent(id)}`, {
            method: "DELETE"
        });
    } catch (error) {
        showToast(error.message, "error");
        return;
    }

    const roleCodes = {
        "BUSINESS OWNER": "OWNER",
        "STOCK MANAGER": "STOCK",
        CASHIER: "CASHIER",
        JIBU: "JIBU",
        WAITER: "WAITER",
        "AGENCY BANKING": "AGENCY BANKING",
        "MTN EXPRESS SHOP": "MTN EXPRESS SHOP",
        "AIRTEL MONEY SHOP": "AIRTEL MONEY SHOP",
        IT: "IT",
        "IT SYSTEM MANAGER": "IT"
    };
    const roleCode = roleCodes[worker.role] || roleCodes["IT SYSTEM MANAGER"];
    const username = worker.username;

    if (username) {
        delete loginSecurity[loginSecurityKey(roleCode, username)];

        const personalInventory = cashierInventories[username] || [];
        personalInventory.forEach(item => {
            const managerProduct = products.find(product => product.id === item.id);
            if (managerProduct)
                managerProduct.quantity += Number(item.quantity) || 0;
        });

        delete cashierInventories[username];
        delete jibuStartupMaterials[username];
        delete businessCapitalAllocations[username];
        delete startupCapitalEvaluations[username];
        delete agencyBanks[username];

        products.forEach(product => {
            if (product.createdBy === username)
                delete product.createdBy;
        });

        stockRequests = stockRequests.filter(request =>
            request.requestedByUsername
                ? request.requestedByUsername !== username
                : request.requestedBy !== worker.name
        );

        sales.forEach(sale => {
            const belongsToUser = sale.cashierUsername
                ? sale.cashierUsername === username
                : sale.cashier === worker.name;

            if (belongsToUser) {
                sale.cashier = "Former User";
                delete sale.cashierUsername;
            }
        });

        businessReports.forEach(report => {
            if (report.submittedByUsername === username) {
                report.submittedBy = "Former User";
                delete report.submittedByUsername;
            }
        });

        activityLog = activityLog.filter(entry => {
            if (entry.username)
                return entry.username !== username;

            if (entry.by === worker.name && entry.role === roleCode)
                return false;

            const description = String(entry.description || "");
            return !description.includes(`requested by ${worker.name}`) &&
                !description.includes(`${worker.name} requested`);
        });
    }

    localStorage.setItem("bar_login_security", JSON.stringify(loginSecurity));

    workers =
        workers.filter(
            worker =>
                worker.id !== id
        );

    const deletingCurrentUser = currentUser && currentUser.username === username;
    logActivity(
        "USER_DATA_PURGED",
        `${currentUser ? currentUser.name : "IT"} deleted a user account and purged its related security and personal inventory data.`
    );

    saveAllData();

    if (deletingCurrentUser) {
        currentUser = null;
        localStorage.removeItem("bar_current_user");
        location.reload();
        return;
    }

    renderWorkers();

    renderUsers();

    updateDashboard();
    refreshStockPages();

}


/* =========================================================
   PRODUCT MODAL
========================================================= */

function openProductModal() {

    if (!currentUser || currentUser.role !== "STOCK")
        return;

    document
        .getElementById("productModal")
        .classList.remove("hidden");

}


function closeProductModal() {

    document
        .getElementById("productModal")
        .classList.add("hidden");

    document
        .getElementById("productForm")
        .reset();

}


function openCashierProductModal() {

    if (!currentUser || currentUser.role !== "CASHIER")
        return;

    document
        .getElementById("cashierProductModal")
        .classList.remove("hidden");
}


function openInventoryProductModal() {

    if (currentUser && currentUser.role === "JIBU") {
        document.getElementById("jibuProductModal").classList.remove("hidden");
        return;
    }

    if (currentUser && ownProductShopRoles.includes(currentUser.role))
        return;

    openCashierProductModal();
}

let editingOwnShopProductId = null;

function loadOwnShopCentralProducts(selectedProductId = "") {

    const select = document.getElementById("ownShopCentralProduct");
    select.innerHTML = "";

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Select a central stock product";
    select.appendChild(placeholder);

    const centralProducts = products.filter(product =>
        !isCashierOrJibuRegisteredProduct(product)
    );

    centralProducts.forEach(product => {
        const option = document.createElement("option");
        option.value = String(product.id);
        option.textContent = `${product.name} (${product.category || "Uncategorized"}; ${Number(product.quantity) || 0} available)`;
        select.appendChild(option);
    });

    if (!centralProducts.length) {
        placeholder.textContent = "No eligible central products available";
        placeholder.disabled = true;
    }

    select.value = selectedProductId === "" || selectedProductId == null
        ? ""
        : String(selectedProductId);

}


function openOwnShopProductModal(productId = null) {

    if (!currentUser || !ownProductShopRoles.includes(currentUser.role))
        return;

    const product = productId === null
        ? null
        : getCashierInventory().find(item =>
            item.id === productId &&
            item.ownerUsername === currentUser.username &&
            item.source === `${currentUser.role.replace(/ /g, "_")}_OWN`
        );
    if (productId !== null && !product)
        return;

    editingOwnShopProductId = product ? product.id : null;
    const shopName = currentUser.role === "MTN EXPRESS SHOP" ? "MTN Express Shop" : "Airtel Money Shop";
    loadOwnShopCentralProducts(product?.centralProductId);
    document.getElementById("ownShopProductModalTitle").textContent = product ? "Edit My Product" : "Add My Product";
    document.getElementById("ownShopProductSubmitButton").textContent = product ? "SAVE PRODUCT" : "ADD TO MY STOCK";
    document.getElementById("ownShopProductName").placeholder = `${shopName} product name`;
    document.getElementById("ownShopProductName").value = product ? product.name : "";
    document.getElementById("ownShopProductCategory").value = product ? product.category || "" : "";
    document.getElementById("ownShopCentralProduct").value = product?.centralProductId == null
        ? ""
        : String(product.centralProductId);
    document.getElementById("ownShopProductPrice").value = product ? product.price : "";
    document.getElementById("ownShopProductQuantity").value = product ? product.quantity : "";
    document.getElementById("ownShopProductModal").classList.remove("hidden");
}

function closeOwnShopProductModal() {
    document.getElementById("ownShopProductModal").classList.add("hidden");
    document.getElementById("ownShopProductForm").reset();
    editingOwnShopProductId = null;
}

document
    .getElementById("ownShopProductForm")
    .addEventListener("submit", function (event) {
        event.preventDefault();

        if (!currentUser || !ownProductShopRoles.includes(currentUser.role))
            return;

        const name = document.getElementById("ownShopProductName").value.trim();
        const category = document.getElementById("ownShopProductCategory").value.trim();
        const centralProductId = document.getElementById("ownShopCentralProduct").value;
        const price = Number(document.getElementById("ownShopProductPrice").value);
        const quantity = Number(document.getElementById("ownShopProductQuantity").value);
        const inventory = getCashierInventory();
        const centralProduct = products.find(item => String(item.id) === centralProductId);
        const duplicate = inventory.some(item =>
            item.id !== editingOwnShopProductId &&
            item.ownerUsername === currentUser.username &&
            item.source === `${currentUser.role.replace(/ /g, "_")}_OWN` &&
            item.name.trim().toLowerCase() === name.toLowerCase()
        );

        if (!name || !Number.isFinite(price) || price <= 0 || !Number.isInteger(quantity) || quantity < 0) {
            showToast("Enter a product name, a selling price greater than zero, and a whole-number quantity of zero or more.", "error");
            return;
        }

        if (!centralProduct || isCashierOrJibuRegisteredProduct(centralProduct)) {
            showToast("Select a valid central stock product that is not registered by a Cashier or JIBU account.", "error");
            return;
        }

        if (duplicate) {
            showToast("You already have a product with this name in your own stock.", "error");
            return;
        }

        let personalProduct = inventory.find(item =>
            item.id === editingOwnShopProductId &&
            item.ownerUsername === currentUser.username &&
            item.source === `${currentUser.role.replace(/ /g, "_")}_OWN`
        );
        const isNewProduct = !personalProduct;

        if (isNewProduct) {
            let id;
            do {
                id = Date.now() + Math.random();
            } while (inventory.some(item => item.id === id) || products.some(item => item.id === id));

            personalProduct = {
                id,
                ownerUsername: currentUser.username,
                source: `${currentUser.role.replace(/ /g, "_")}_OWN`
            };
            inventory.push(personalProduct);
        }

        personalProduct.name = name;
        personalProduct.category = category;
        personalProduct.centralProductId = centralProduct.id;
        personalProduct.price = price;
        personalProduct.priceSet = true;
        personalProduct.quantity = quantity;

        logActivity(
            `${currentUser.role.replace(/ /g, "_")}_PRODUCT_${isNewProduct ? "ADDED" : "UPDATED"}`,
            `${currentUser.name} ${isNewProduct ? "added" : "updated"} own product "${name}" (${quantity} in stock).`
        );
        saveAllData();
        closeOwnShopProductModal();
        renderCashierStock();
        loadCashierProducts();
        renderStockStatus();
        updateDashboard();
    });


function closeJibuProductModal() {

    document.getElementById("jibuProductModal").classList.add("hidden");
    document.getElementById("jibuProductForm").reset();

    const preview = document.getElementById("jibuProductPreview");
    preview.removeAttribute("src");
    preview.classList.add("hidden");
}


document
    .getElementById("jibuProductImage")
    .addEventListener("change", function () {
        const file = this.files[0];
        const preview = document.getElementById("jibuProductPreview");

        if (!file) {
            preview.removeAttribute("src");
            preview.classList.add("hidden");
            return;
        }

        if (!file.type.startsWith("image/") || file.size > 1024 * 1024) {
            showToast("Choose an image no larger than 1 MB.", "error");
            this.value = "";
            preview.removeAttribute("src");
            preview.classList.add("hidden");
            return;
        }

        preview.src = URL.createObjectURL(file);
        preview.classList.remove("hidden");
    });


document
    .getElementById("jibuProductForm")
    .addEventListener("submit", function (event) {

        event.preventDefault();

        if (!currentUser || currentUser.role !== "JIBU")
            return;

        const file = document.getElementById("jibuProductImage").files[0];
        const name = document.getElementById("jibuProductName").value.trim();
        const proposedPrice = Number(document.getElementById("jibuProductPrice").value);
        const quantity = Number(document.getElementById("jibuProductQuantity").value);

        if (!file || !file.type.startsWith("image/") || file.size > 1024 * 1024) {
            showToast("Choose a product image no larger than 1 MB.", "error");
            return;
        }

        if (!name || !Number.isFinite(proposedPrice) || proposedPrice <= 0 || !Number.isInteger(quantity) || quantity <= 0) {
            showToast("Enter a product name, a valid proposed price, and a whole-number quantity greater than zero.", "error");
            return;
        }

        if (products.some(product => product.name.toLowerCase() === name.toLowerCase())) {
            showToast("A product with this name already exists. Request stock for the existing product instead.", "error");
            return;
        }

        const reader = new FileReader();
        reader.onload = () => {
            const productId = Date.now() + Math.random();
            const image = reader.result;
            const product = {
                id: productId,
                name,
                category: "JIBU",
                price: 0,
                proposedPrice,
                priceSet: false,
                quantity: 0,
                image,
                createdBy: currentUser.username
            };
            const batchId = Date.now();
            const request = {
                id: batchId,
                batchId,
                productId,
                productName: name,
                quantity,
                unitPrice: proposedPrice,
                proposedPrice,
                totalAmount: proposedPrice * quantity,
                requestedBy: currentUser.name,
                requestedByUsername: currentUser.username,
                status: "PENDING",
                dateKey: todayKey(),
                dateTime: new Date().toLocaleString(),
                newProductImage: image
            };

            products.push(product);
            getCashierInventory().push({ ...product });
            stockRequests.push(request);

            logActivity(
                "JIBU_PRODUCT_REQUESTED",
                `${currentUser.name} registered ${name} and requested ${quantity} units at a proposed price of ${money(proposedPrice)} each.`
            );
            saveAllData();
            closeJibuProductModal();
            renderCashierStock();
            renderMyStockRequests();
            renderStock();
            renderOwnerStock();
            renderStockStatus();
            updateDashboard();
            showToast("Product registered. Stock will be added to your inventory only after Stock Manager approval.", "success");
        };
        reader.readAsDataURL(file);
    });


function closeCashierProductModal() {

    document
        .getElementById("cashierProductModal")
        .classList.add("hidden");

    document
        .getElementById("cashierProductForm")
        .reset();
}


document
    .getElementById("cashierProductForm")
    .addEventListener("submit", function (event) {

        event.preventDefault();

        if (!currentUser || currentUser.role !== "CASHIER")
            return;

        const name = document
            .getElementById("cashierNewProductName")
            .value
            .trim();
        const category = document
            .getElementById("cashierNewProductCategory")
            .value
            .trim();
        if (!name) {
            showToast("Enter a product name.", "error");
            return;
        }

        if (products.some(product => product.name.toLowerCase() === name.toLowerCase())) {
            showToast("A product with this name already exists.", "error");
            return;
        }

        const product = {
            id: Date.now() + Math.random(),
            name,
            category,
            price: 0,
            priceSet: false,
            quantity: 0,
            createdBy: currentUser.username
        };

        products.push(product);
        getCashierInventory().push({ ...product });

        logActivity(
            "PRODUCT_ADDED",
            `${currentUser.name} created product "${product.name}" with zero stock`
        );

        saveAllData();
        closeCashierProductModal();
        renderCashierStock();
        loadCashierProducts();
        renderStock();
        renderOwnerStock();
        renderStockStatus();
        updateDashboard();
    });


/* =========================================================
   ADD PRODUCT
========================================================= */

document
    .getElementById("productForm")
    .addEventListener(
        "submit",
        function (event) {

            event.preventDefault();

            if (!currentUser || currentUser.role !== "STOCK") {
                showToast("Only the Stock Manager can create products or set their prices.", "error");
                return;
            }


            const product = {

                id:
                    Date.now(),

                name:
                    document
                        .getElementById(
                            "productName"
                        )
                        .value
                        .trim(),

                category:
                    document
                        .getElementById(
                            "productCategory"
                        )
                        .value
                        .trim(),

                price:
                    Number(
                        document
                            .getElementById(
                                "productPrice"
                            )
                            .value
                    ),

                priceSet:
                    true,

                quantity:
                    Number(
                        document
                            .getElementById(
                                "productQuantity"
                            )
                            .value
                    )

            };


            products.push(product);

            logActivity(
                "PRODUCT_ADDED",
                `${currentUser.name} added product "${product.name}" (qty: ${product.quantity})`
            );

            saveAllData();

            closeProductModal();

            renderStock();

            renderOwnerStock();

            renderStockStatus();

            updateDashboard();


            showToast(
                "Product added successfully.", "success");

        }
    );


/* =========================================================
   STOCK MANAGER
========================================================= */

let profitCalculatorLineId = 0;

function renderStockProfitCalculator() {
    if (!currentUser || currentUser.role !== "STOCK")
        return;

    const lines = document.getElementById("profitProductLines");
    if (!lines)
        return;

    lines.innerHTML = "";
    profitCalculatorLineId = 0;
    addProfitProductLine();
    updateStockProfitCalculator();
}

function addProfitProductLine() {
    if (!currentUser || currentUser.role !== "STOCK")
        return;

    const lines = document.getElementById("profitProductLines");
    if (!lines)
        return;

    const lineId = ++profitCalculatorLineId;
    const row = document.createElement("div");
    row.className = "stock-request-item profit-product-line";
    row.dataset.lineId = String(lineId);

    const productOptions = products.map(product => {
        const canPrice = product.priceSet !== false &&
            Number.isFinite(Number(product.price)) &&
            Number(product.price) > 0;
        const label = `${safe(product.name)}${canPrice ? ` — ${money(product.price)} each` : " — selling price not set"}`;
        return `<option value="${safe(product.id)}"${canPrice ? "" : " disabled"}>${label}</option>`;
    }).join("");

    row.innerHTML = `
        <div class="stock-request-field">
            <label for="profitProduct${lineId}">Product</label>
            <select id="profitProduct${lineId}" class="profit-product-select">
                <option value="">Select a product</option>
                ${productOptions}
            </select>
        </div>
        <div class="stock-request-field">
            <label for="profitQuantity${lineId}">Purchased quantity</label>
            <input id="profitQuantity${lineId}" class="profit-quantity" type="number" min="1" step="1" value="1">
        </div>
        <div class="stock-request-field">
            <label for="profitPurchaseUnit${lineId}">Purchase cost / unit (RWF)</label>
            <input id="profitPurchaseUnit${lineId}" class="profit-purchase-unit" type="number" min="0" step="any" placeholder="Enter cost">
        </div>
        <div class="stock-request-field">
            <label>Sale price / unit</label>
            <output class="profit-sale-unit">—</output>
        </div>
        <div class="stock-request-field">
            <label>Purchase total</label>
            <output class="profit-line-purchase">—</output>
        </div>
        <div class="stock-request-field">
            <label>Expected sales</label>
            <output class="profit-line-sales">—</output>
        </div>
        <div class="stock-request-field">
            <label>Expected profit</label>
            <output class="profit-line-total">—</output>
        </div>
        <button type="button" class="remove-request-item" aria-label="Remove product line">Remove</button>
    `;

    row.addEventListener("input", updateStockProfitCalculator);
    row.addEventListener("change", updateStockProfitCalculator);
    row.querySelector(".remove-request-item").addEventListener("click", () => {
        row.remove();
        updateStockProfitCalculator();
    });
    lines.appendChild(row);
    updateStockProfitCalculator();
}

function updateStockProfitCalculator() {
    const lines = document.getElementById("profitProductLines");
    if (!lines)
        return;

    const rows = Array.from(lines.querySelectorAll(".profit-product-line"));
    const selectedIds = rows
        .map(row => row.querySelector(".profit-product-select").value)
        .filter(Boolean);
    const duplicateProducts = new Set(selectedIds.filter((id, index) => selectedIds.indexOf(id) !== index));

    let purchaseTotal = 0;
    let salesTotal = 0;
    let hasIncompleteLine = rows.length === 0;

    rows.forEach(row => {
        const select = row.querySelector(".profit-product-select");
        const quantity = Number(row.querySelector(".profit-quantity").value);
        const purchaseUnit = Number(row.querySelector(".profit-purchase-unit").value);
        const product = products.find(item => String(item.id) === select.value);
        const saleUnit = product && product.priceSet !== false ? Number(product.price) : NaN;
        const isComplete = product &&
            Number.isInteger(quantity) && quantity > 0 &&
            row.querySelector(".profit-purchase-unit").value !== "" &&
            Number.isFinite(purchaseUnit) && purchaseUnit >= 0 &&
            Number.isFinite(saleUnit) && saleUnit > 0 &&
            !duplicateProducts.has(select.value);

        row.querySelector(".profit-sale-unit").textContent =
            Number.isFinite(saleUnit) ? money(saleUnit) : "—";

        if (!isComplete) {
            hasIncompleteLine = true;
            row.querySelector(".profit-line-purchase").textContent = "—";
            row.querySelector(".profit-line-sales").textContent = "—";
            row.querySelector(".profit-line-total").textContent =
                duplicateProducts.has(select.value) ? "Product already selected" : "—";
            row.classList.toggle("profit-duplicate-line", duplicateProducts.has(select.value));
            return;
        }

        row.classList.remove("profit-duplicate-line");
        const linePurchase = quantity * purchaseUnit;
        const lineSales = quantity * saleUnit;
        const lineProfit = lineSales - linePurchase;
        purchaseTotal += linePurchase;
        salesTotal += lineSales;

        row.querySelector(".profit-line-purchase").textContent = money(linePurchase);
        row.querySelector(".profit-line-sales").textContent = money(lineSales);
        row.querySelector(".profit-line-total").textContent = money(lineProfit);
    });

    const count = document.getElementById("profitProductCount");
    const purchaseOutput = document.getElementById("profitPurchaseTotal");
    const salesOutput = document.getElementById("profitSalesTotal");
    const profitOutput = document.getElementById("profitGrandTotal");
    const hint = document.getElementById("profitCalculationHint");
    const submitButton = document.getElementById("submitProfitReportButton");
    const receiptInput = document.getElementById("profitPurchaseReceipt");
    const receipt = receiptInput && receiptInput.files[0];
    const hasValidReceipt = receipt && receipt.type === "application/pdf";
    if (count)
        count.textContent = String(selectedIds.length);

    if (hasIncompleteLine) {
        purchaseOutput.textContent = "—";
        salesOutput.textContent = "—";
        profitOutput.textContent = "—";
        if (submitButton)
            submitButton.disabled = true;
        hint.textContent = duplicateProducts.size
            ? "Each product can only be selected once. Change or remove the duplicate product line."
            : hasValidReceipt
                ? "Select a priced product and enter its purchase cost to calculate all totals."
                : "Select products, enter purchase costs, and attach a PDF receipt to submit.";
        return;
    }

    purchaseOutput.textContent = money(purchaseTotal);
    salesOutput.textContent = money(salesTotal);
    profitOutput.textContent = money(salesTotal - purchaseTotal);
    if (submitButton)
        submitButton.disabled = !hasValidReceipt;
    hint.textContent = hasValidReceipt
        ? "Expected profit = expected sales − total purchase cost."
        : "Attach a PDF purchase receipt to submit this report to the Business Owner.";
}

async function submitStockProfitReport() {
    if (!currentUser || currentUser.role !== "STOCK") {
        showToast("Only the Stock Manager can submit product profit reports.", "error");
        return;
    }

    const lines = document.getElementById("profitProductLines");
    const rows = lines ? Array.from(lines.querySelectorAll(".profit-product-line")) : [];
    if (!rows.length) {
        showToast("Add at least one product before submitting the report.", "error");
        return;
    }

    const receipt = document.getElementById("profitPurchaseReceipt").files[0];
    if (!receipt) {
        showToast("Upload the purchased product receipt PDF before submitting.", "error");
        return;
    }
    if (receipt.type !== "application/pdf") {
        showToast("The purchased product receipt must be a PDF file.", "error");
        return;
    }

    const items = [];
    const selectedIds = rows.map(row => row.querySelector(".profit-product-select").value).filter(Boolean);
    if (new Set(selectedIds).size !== selectedIds.length) {
        showToast("Each product can only be included once in a report.", "error");
        return;
    }

    for (const row of rows) {
        const productId = row.querySelector(".profit-product-select").value;
        const product = products.find(item => String(item.id) === productId);
        const quantity = Number(row.querySelector(".profit-quantity").value);
        const purchaseInput = row.querySelector(".profit-purchase-unit").value;
        const purchaseUnit = Number(purchaseInput);
        const saleUnit = product && product.priceSet !== false ? Number(product.price) : NaN;

        if (!product || !Number.isInteger(quantity) || quantity <= 0 ||
            purchaseInput === "" || !Number.isFinite(purchaseUnit) || purchaseUnit < 0 ||
            !Number.isFinite(saleUnit) || saleUnit <= 0) {
            showToast("Select a priced product, enter a valid purchase quantity, and provide its purchase cost.", "error");
            return;
        }

        const purchaseTotal = quantity * purchaseUnit;
        const salesTotal = quantity * saleUnit;
        items.push({
            productId: product.id,
            name: product.name,
            quantity,
            purchaseUnit,
            saleUnit,
            purchaseTotal,
            salesTotal,
            profit: salesTotal - purchaseTotal
        });
    }

    let receiptData;
    try {
        receiptData = await readFileAsDataUrl(receipt);
    } catch (error) {
        showToast(error.message || "The purchase receipt could not be read.", "error");
        return;
    }

    const report = {
        id: Date.now() + Math.random(),
        submittedBy: currentUser.name,
        submittedAt: new Date().toLocaleString(),
        receiptName: receipt.name,
        receiptData,
        items,
        purchaseTotal: items.reduce((total, item) => total + item.purchaseTotal, 0),
        salesTotal: items.reduce((total, item) => total + item.salesTotal, 0),
        profitTotal: items.reduce((total, item) => total + item.profit, 0)
    };

    stockProfitReports.push(report);
    if (!await saveAllData()) {
        stockProfitReports.pop();
        return;
    }

    document.getElementById("profitPurchaseReceipt").value = "";
    updateStockProfitCalculator();
    showToast("Product profit report and purchase receipt submitted to the Business Owner.", "success");
}

function renderStockProfitReports() {
    if (!currentUser || currentUser.role !== "OWNER")
        return;

    const container = document.getElementById("ownerStockProfitReports");
    if (!container)
        return;

    if (!stockProfitReports.length) {
        container.innerHTML = '<div class="table-box">No product profit reports have been submitted.</div>';
        return;
    }

    container.innerHTML = stockProfitReports.slice().reverse().map(report => `
        <section class="table-box stock-profit-report">
            <div class="page-header">
                <div>
                    <h3>Submitted by ${safe(report.submittedBy || "Stock Manager")}</h3>
                    <p>${safe(report.submittedAt || "-")}</p>
                </div>
            </div>
            <div class="table-box stock-profit-report-table">
                <table>
                    <thead>
                        <tr>
                            <th>Product</th>
                            <th>Quantity</th>
                            <th>Purchase / Unit</th>
                            <th>Sale / Unit</th>
                            <th>Purchase Total</th>
                            <th>Expected Sales</th>
                            <th>Expected Profit</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${(report.items || []).map(item => `
                            <tr>
                                <td>${safe(item.name || "-")}</td>
                                <td>${Number(item.quantity) || 0}</td>
                                <td>${money(item.purchaseUnit)}</td>
                                <td>${money(item.saleUnit)}</td>
                                <td>${money(item.purchaseTotal)}</td>
                                <td>${money(item.salesTotal)}</td>
                                <td>${money(item.profit)}</td>
                            </tr>
                        `).join("")}
                    </tbody>
                    <tfoot>
                        <tr>
                            <th colspan="4">Combined totals</th>
                            <th>${money(report.purchaseTotal)}</th>
                            <th>${money(report.salesTotal)}</th>
                            <th>${money(report.profitTotal)}</th>
                        </tr>
                    </tfoot>
                </table>
            </div>
        </section>
    `).join("");
}

function renderOwnerPurchasedReceipts() {
    if (!currentUser || currentUser.role !== "OWNER")
        return;

    const container = document.getElementById("ownerPurchasedReceipts");
    if (!container)
        return;

    const receipts = stockProfitReports
        .filter(report =>
            typeof report.receiptData === "string" &&
            report.receiptData.startsWith("data:application/pdf;base64,")
        )
        .slice()
        .reverse();

    if (!receipts.length) {
        container.textContent = "No purchased product receipts have been submitted.";
        return;
    }

    container.innerHTML = `
        <table>
            <thead>
                <tr>
                    <th>Receipt</th>
                    <th>Submitted By</th>
                    <th>Submitted At</th>
                    <th>Products</th>
                    <th>Purchase Total</th>
                    <th>Expected Profit</th>
                    <th>PDF</th>
                </tr>
            </thead>
            <tbody>
                ${receipts.map(report => `
                    <tr>
                        <td>${safe(report.receiptName || "Purchase receipt.pdf")}</td>
                        <td>${safe(report.submittedBy || "Stock Manager")}</td>
                        <td>${safe(report.submittedAt || "-")}</td>
                        <td>${(report.items || []).map(item => safe(item.name || "-")).join(", ")}</td>
                        <td>${money(report.purchaseTotal)}</td>
                        <td>${money(report.profitTotal)}</td>
                        <td><a href="${safe(report.receiptData)}" target="_blank" rel="noreferrer">View PDF</a></td>
                    </tr>
                `).join("")}
            </tbody>
        </table>
    `;
}

function renderStock() {

    const table =
        document.getElementById(
            "stockTable"
        );

    if (!table)
        return;

    table.innerHTML = "";

    const searchInput = document.getElementById("stockSearch");
    const searchTerm = searchInput ? searchInput.value.trim().toLowerCase() : "";
    const matchingProducts = products.filter(product =>
        `${product.name || ""} ${product.category || ""}`
            .toLowerCase()
            .includes(searchTerm)
    );
    const count = document.getElementById("stockSearchCount");

    if (count)
        count.textContent = `${matchingProducts.length} of ${products.length} products`;

    if (!matchingProducts.length) {
        table.innerHTML = `<tr><td colspan="6">${searchTerm ? "No products match your search." : "No products found."}</td></tr>`;
        return;
    }

    matchingProducts.forEach(product => {

        const status =
            product.quantity > 0
                ? "AVAILABLE"
                : "OUT OF STOCK";


        const row =
            document.createElement("tr");


        row.innerHTML = `

            <td>
                <div class="inventory-product inventory-product-main">
                    ${product.image
                        ? `<img class="inventory-product-photo" src="${safe(product.image)}" alt="">`
                        : `<span class="inventory-product-placeholder">${safe((product.name || "?").charAt(0).toUpperCase())}</span>`}
                    <div>
                        <b>${safe(product.name)}</b>
                        <small>Product ID: ${safe(product.id)}</small>
                    </div>
                </div>
            </td>

            <td>
                ${safe(product.category || "-")}
            </td>

            <td>
                ${product.priceSet === false ? "NOT SET" : money(product.price)}
            </td>

            <td>
                ${safe(product.quantity)}
            </td>

            <td>
                <span class="inventory-status ${product.quantity > 0 ? "available" : "out-stock"}">
                    ${product.quantity > 0 ? "AVAILABLE" : "OUT OF STOCK"}
                </span>
            </td>

            <td>
                <div class="inventory-actions">
                    <button class="action-button increase" onclick="increaseStock(${jsArg(product.id)})">+ Add</button>
                    <button class="action-button decrease" onclick="decreaseStock(${jsArg(product.id)})">- Remove</button>
                    <button class="action-button edit" onclick="editProduct(${jsArg(product.id)})">Edit</button>
                    <button class="action-button remove" onclick="removeProduct(${jsArg(product.id)})">Delete</button>
                </div>
            </td>

        `;


        table.appendChild(row);

    });

}


/* =========================================================
   OWNER STOCK
========================================================= */

function renderOwnerStock() {

    const table =
        document.getElementById(
            "ownerStockTable"
        );

    if (!table)
        return;

    const selector = document.getElementById("ownerStockAccount");
    const eligibleRoles = ["CASHIER", "STOCK", "JIBU", "MTN EXPRESS SHOP", "AIRTEL MONEY SHOP"];
    const selectedKey = selector?.value || "__CENTRAL_STOCK__";

    if (selector) {
        const previousValue = selector.value;
        selector.innerHTML = '<option value="__CENTRAL_STOCK__">STOCK MANAGER - Central Stock</option>';

        workers
            .filter(worker => eligibleRoles.includes(normalizeRoleCode(worker.role)))
            .filter(worker => normalizeRoleCode(worker.role) !== "STOCK")
            .sort((a, b) => {
                const roleA = normalizeRoleCode(a.role);
                const roleB = normalizeRoleCode(b.role);
                return roleA.localeCompare(roleB) || String(a.name || "").localeCompare(String(b.name || ""));
            })
            .forEach(worker => {
                const role = normalizeRoleCode(worker.role);
                const option = document.createElement("option");
                option.value = worker.username || getCashierInventoryKey(worker.username, worker.name);
                option.textContent = `${role} - ${worker.name || worker.username}`;
                selector.appendChild(option);
            });

        if ([...selector.options].some(option => option.value === previousValue))
            selector.value = previousValue;
    }

    const activeKey = selector?.value || selectedKey;
    let visibleProducts = [];

    if (activeKey === "__CENTRAL_STOCK__") {
        visibleProducts = products;
    } else {
        visibleProducts = Array.isArray(cashierInventories[activeKey])
            ? cashierInventories[activeKey]
            : [];
    }

    table.innerHTML = "";


    visibleProducts.forEach(product => {

        const row =
            document.createElement("tr");


        row.innerHTML = `

            <td>
                <div class="owner-stock-product">
                    <span class="owner-stock-product-icon">${safe((product.name || "?").charAt(0).toUpperCase())}</span>
                    <div>
                        <b>${safe(product.name)}</b>
                        <small>${safe(product.category || "Uncategorized")}</small>
                    </div>
                </div>
            </td>

            <td>
                ${safe(product.category || "-")}
            </td>

            <td>
                ${product.priceSet === false ? "NOT SET" : money(product.price)}
            </td>

            <td>
                ${safe(product.quantity)}
            </td>

            <td>
                <span class="owner-stock-status ${product.quantity > 0 ? "available" : "out-stock"}">
                    ${product.quantity > 0 ? "AVAILABLE" : "OUT OF STOCK"}
                </span>
            </td>

        `;


        table.appendChild(row);

    });

    if (!visibleProducts.length) {
        table.innerHTML = '<tr><td colspan="5">No stock available for the selected account.</td></tr>';
    }

    const count = document.getElementById("ownerStockCount");
    if (count)
        count.textContent = `${visibleProducts.length} product${visibleProducts.length === 1 ? "" : "s"}`;

    const selectionLabel = document.getElementById("ownerStockSelectionLabel");
    if (selectionLabel) {
        const selectedOption = selector?.selectedOptions?.[0];
        selectionLabel.textContent = selectedOption?.textContent || "Central inventory";
    }

}


function exportOwnerStockToExcel() {

    if (!currentUser || currentUser.role !== "OWNER") {
        showToast("Only the Business Owner can export the stock report.", "error");
        return;
    }

    const selector = document.getElementById("ownerStockAccount");
    const selectedKey = selector?.value || "__CENTRAL_STOCK__";
    const inventory = selectedKey === "__CENTRAL_STOCK__"
        ? products
        : (cashierInventories[selectedKey] || []);
    const filename = selectedKey === "__CENTRAL_STOCK__"
        ? "stock-manager-inventory"
        : `account-inventory-${selectedKey}`;

    downloadInventoryExcel(inventory, filename);

}


function exportStockManagerInventoryToExcel() {

    if (!currentUser || currentUser.role !== "STOCK") {
        showToast("Only the Stock Manager can export the inventory report.", "error");
        return;
    }

    downloadInventoryExcel(products, "stock-manager-inventory");

}


function exportCashierInventoryToExcel() {

    if (!currentUser || currentUser.role !== "CASHIER") {
        showToast("Only the Cashier can export this inventory report.", "error");
        return;
    }

    downloadInventoryExcel(getCashierInventory(), "cashier-inventory");

}


function downloadInventoryExcel(inventory, filenamePrefix) {

    const escapeXml = value =>
        String(value ?? "")
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&apos;");

    const stringCell = value =>
        `<Cell><Data ss:Type="String">${escapeXml(value)}</Data></Cell>`;

    const numberCell = value => {
        const number = Number(value);
        return Number.isFinite(number)
            ? `<Cell><Data ss:Type="Number">${number}</Data></Cell>`
            : stringCell(value);
    };

    const rows = [
        ["Product", "Category", "Price (RWF)", "Quantity", "Status"],
        ...inventory.map(product => [
            product.name || "",
            product.category || "",
            product.priceSet === false
                ? (product.proposedPrice ? `${product.proposedPrice} (pending)` : "NOT SET")
                : Number(product.price),
            Number(product.quantity) || 0,
            Number(product.quantity) > 0 ? "AVAILABLE" : "OUT OF STOCK"
        ])
    ];

    const worksheetRows = rows.map((row, index) => {
        const cells = row.map(value =>
            index > 0 && typeof value === "number"
                ? numberCell(value)
                : stringCell(value)
        ).join("");

        return `<Row>${cells}</Row>`;
    }).join("");

    const workbook = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Worksheet ss:Name="Stock Inventory">
  <Table>${worksheetRows}</Table>
 </Worksheet>
</Workbook>`;

    const date = new Date().toISOString().slice(0, 10);
    const file = new Blob(["\uFEFF", workbook], {
        type: "application/vnd.ms-excel;charset=utf-8"
    });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");

    link.href = url;
    link.download = `${filenamePrefix}-${date}.xls`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

}


/* =========================================================
   STOCK ADD
========================================================= */

async function increaseStock(id) {

    const product =
        products.find(
            p => p.id === id
        );


    if (!product)
        return;


    const result = await formDialog({
        title: `Add stock: ${product.name}`,
        message: `Current quantity: ${product.quantity}.`,
        fields: [{ name: "amount", label: "Quantity to add", type: "number", inputMode: "numeric", min: 1, step: 1 }],
        confirmLabel: "Add stock",
        validate: values => positiveWholeNumberError(values.amount)
    });

    if (!result)
        return;

    const amount = Number(result.amount);

    product.quantity += amount;

    logActivity(
        "STOCK_INCREASED",
        `${currentUser.name} manually added ${amount} x ${product.name} to stock`
    );

    saveAllData();

    refreshStockPages();

}


/* =========================================================
   STOCK DECREASE
========================================================= */

async function decreaseStock(id) {

    const product =
        products.find(
            p => p.id === id
        );


    if (!product)
        return;


    const result = await formDialog({
        title: `Remove stock: ${product.name}`,
        message: `Current quantity: ${product.quantity}.`,
        fields: [{ name: "amount", label: "Quantity to remove", type: "number", inputMode: "numeric", min: 1, max: product.quantity, step: 1 }],
        confirmLabel: "Remove stock",
        validate: values => positiveWholeNumberError(values.amount) ||
            (Number(values.amount) > product.quantity ? `You cannot remove more than the ${product.quantity} in stock.` : null)
    });

    if (!result)
        return;

    const amount = Number(result.amount);

    product.quantity -= amount;

    saveAllData();

    refreshStockPages();

}


/* =========================================================
   EDIT PRODUCT
========================================================= */

async function editProduct(id) {

    if (!currentUser || currentUser.role !== "STOCK") {
        showToast("Only the Stock Manager can change product prices.", "error");
        return;
    }

    const product =
        products.find(
            p => p.id === id
        );


    if (!product)
        return;


    const result = await formDialog({
        title: "Edit product",
        fields: [
            { name: "name", label: "Product name", value: product.name, maxLength: 120 },
            { name: "price", label: "Selling price (RWF)", type: "number", inputMode: "decimal", min: 0, step: "any", value: String(product.price ?? "") }
        ],
        confirmLabel: "Save changes",
        validate: values => {
            if (!values.name)
                return "Enter a product name.";
            const price = Number(values.price);
            if (values.price === "" || !Number.isFinite(price) || price < 0)
                return "Enter a valid price of zero or more.";
            return null;
        }
    });

    if (!result)
        return;

    product.name =
        result.name;

    product.price =
        Number(result.price);

    product.priceSet =
        true;


    saveAllData();

    refreshStockPages();

}


/* =========================================================
   REMOVE PRODUCT
========================================================= */

async function removeProduct(id) {

    if (!(await confirmDialog("This product will be removed from the catalog.", { title: "Delete this product?", confirmLabel: "Delete product", danger: true })))
        return;


    products =
        products.filter(
            p => p.id !== id
        );


    saveAllData();

    refreshStockPages();

}


async function removeAllProducts() {

    if (!currentUser || currentUser.role !== "STOCK") {
        showToast("Only the Stock Manager can remove all products.", "error");
        return;
    }

    if (!products.length && !Object.keys(cashierInventories).length)
        return;

    if (!(await confirmDialog("All saved products and distributed stock will be deleted. This cannot be undone.", { title: "Delete all products?", confirmLabel: "Delete everything", danger: true })))
        return;

    products = [];
    cashierInventories = {};
    saveAllData();
    refreshStockPages();
    showToast("All saved products have been deleted.", "success");

}


/* =========================================================
   REFRESH STOCK
========================================================= */

function refreshStockPages() {

    renderStock();

    renderOwnerStock();

    renderStockStatus();

    loadCashierProducts();

    renderCashierStock();

    updateDashboard();

}


/* =========================================================
   STOCK STATUS
========================================================= */

function renderStockStatus() {

    const grid =
        document.getElementById(
            "stockStatusGrid"
        );

    grid.innerHTML = "";


    const inventory = currentUser && salesInventoryRoles.includes(currentUser.role)
        ? getCashierInventory()
        : products;

    inventory.forEach(product => {

        const available =
            product.quantity > 0;


        const card =
            document.createElement("div");

        card.className =
            "status-card";


        card.innerHTML = `

            <h3>
                ${safe(product.name)}
            </h3>

            <p>
                Quantity:
                <b>
                    ${safe(product.quantity)}
                </b>
            </p>

            <br>

            <span
                class="${available
                ? "status-available"
                : "status-empty"
            }"
            >

                ${available
                ? "✓ PRODUCT AVAILABLE"
                : "✕ OUT OF STOCK"
            }

            </span>

        `;


        grid.appendChild(card);

    });

}


/* =========================================================
   CASHIER PRODUCT LIST
========================================================= */

function loadCashierProducts() {

    const select =
        document.getElementById(
            "cashierProduct"
        );


    if (!select || !currentUser || !salesInventoryRoles.includes(currentUser.role))
        return;


    select.innerHTML = `

        <option value="">
            Select Product
        </option>

    `;


    getCashierInventory()
        .filter(
            product =>
                product.quantity > 0
        )
        .forEach(product => {

            const option =
                document.createElement(
                    "option"
                );


            option.value =
                product.id;


            option.textContent =
                `${product.name} - ${money(product.price)}`;


            select.appendChild(option);

        });

}


/* =========================================================
   SELECT PRODUCT
========================================================= */

function showSelectedProduct() {

    const id =
        Number(
            document
                .getElementById(
                    "cashierProduct"
                )
                .value
        );


    const product =
        getCashierInventory().find(
            p => p.id === id
        );


    if (!product) {

        document
            .getElementById(
                "selectedProductName"
            )
            .textContent =
            "No product selected";


        document
            .getElementById(
                "selectedProductPrice"
            )
            .textContent =
            "0 RWF";


        document
            .getElementById(
                "selectedProductStock"
            )
            .textContent =
            "0";


        return;

    }


    document
        .getElementById(
            "selectedProductName"
        )
        .textContent =
        product.name;


    document
        .getElementById(
            "selectedProductPrice"
        )
        .textContent =
        money(product.price);


    document
        .getElementById(
            "selectedProductStock"
        )
        .textContent =
        product.quantity;

}


/* =========================================================
   QUANTITY
========================================================= */

function increaseSaleQuantity() {

    const input =
        document.getElementById(
            "saleQuantity"
        );


    let value =
        Number(input.value) || 1;


    value++;


    const id =
        Number(
            document
                .getElementById(
                    "cashierProduct"
                )
                .value
        );


    const product =
        getCashierInventory().find(
            p => p.id === id
        );


    if (
        product &&
        value > product.quantity
    ) {

        value =
            product.quantity;

    }


    input.value =
        value;

}


function decreaseSaleQuantity() {

    const input =
        document.getElementById(
            "saleQuantity"
        );


    let value =
        Number(input.value) || 1;


    value--;


    if (value < 1)
        value = 1;


    input.value =
        value;

}


/* =========================================================
   ADD PRODUCT TO SALE
========================================================= */

function addProductToSale() {

    const id =
        Number(
            document
                .getElementById(
                    "cashierProduct"
                )
                .value
        );


    const quantity =
        Number(
            document
                .getElementById(
                    "saleQuantity"
                )
                .value
        );


    if (!id) {

        showToast(
            "Please select a product.", "error");

        return;

    }


    const product =
        getCashierInventory().find(
            p => p.id === id
        );


    if (!product)
        return;


    if (
        quantity <= 0 ||
        quantity > product.quantity
    ) {

        showToast(
            "Invalid quantity.", "error");

        return;

    }


    const existing =
        cart.find(
            item =>
                item.productId === id
        );


    if (existing) {

        if (
            existing.quantity + quantity >
            product.quantity
        ) {

            showToast(
                "Not enough stock.", "error");

            return;

        }


        existing.quantity +=
            quantity;

    }

    else {

        cart.push({

            productId:
                product.id,

            name:
                product.name,

            price:
                product.price,

            quantity:
                quantity

        });

    }


    renderCart();

}


/* =========================================================
   RENDER CART
========================================================= */

function renderCart() {

    const cartElement =
        document.getElementById(
            "cart"
        );


    cartElement.innerHTML = "";


    if (cart.length === 0) {

        cartElement.innerHTML =
            "<p>No products selected.</p>";

        updateSaleCalculator();

        return;

    }


    cart.forEach(
        (item, index) => {

            const subtotal =
                item.price *
                item.quantity;


            const div =
                document.createElement(
                    "div"
                );


            div.className =
                "cart-item";


            div.innerHTML = `

                <div>

                    <b>
                        ${safe(item.name)}
                    </b>

                    <br>

                    ${safe(item.quantity)}
                    ×
                    ${money(item.price)}

                </div>


                <div>

                    <b>
                        ${money(subtotal)}
                    </b>

                    <br>

                    <button
                        class="cart-remove"
                        onclick="removeCartItem(${jsArg(index)})"
                    >
                        Remove
                    </button>

                </div>

            `;


            cartElement.appendChild(div);

        }
    );


    updateSaleCalculator();

}


/* =========================================================
   REMOVE CART ITEM
========================================================= */

function removeCartItem(index) {

    cart.splice(index, 1);

    renderCart();

}


/* =========================================================
   CALCULATE TOTAL
========================================================= */

function getCartTotal() {

    return cart.reduce(
        (total, item) =>

            total +
            item.price *
            item.quantity,

        0
    );

}


function updateSaleCalculator() {

    const total =
        getCartTotal();


    document
        .getElementById(
            "subtotal"
        )
        .textContent =
        money(total);


    calculateChange();

}


/* =========================================================
   CALCULATE CHANGE
========================================================= */

function calculateChange() {

    const total =
        getCartTotal();


    const paid =
        Number(
            document
                .getElementById(
                    "amountPaid"
                )
                .value
        ) || 0;


    const change =
        Math.max(
            0,
            paid - total
        );


    document
        .getElementById(
            "change"
        )
        .textContent =
        money(change);

}


/* =========================================================
   COMPLETE SALE (cash or mobile money through pawaPay)
========================================================= */

function getSelectedPaymentMethod() {
    const selected = document.querySelector("input[name='paymentMethod']:checked");
    return selected ? selected.value : "CASH";
}

function setupPaymentMethodUi() {
    const payments = window.appConfig?.payments || {};
    const option = document.getElementById("mobileMoneyOption");
    const providerSelect = document.getElementById("momoProvider");
    if (!option || !providerSelect)
        return;

    option.classList.toggle("hidden", !payments.enabled);
    document.getElementById("momoTestBadge")?.classList.toggle("hidden", !payments.testMode);
    if (!payments.enabled) {
        document.querySelector("input[name='paymentMethod'][value='CASH']").checked = true;
    }
    if (providerSelect.options.length <= 1) {
        (payments.providers || []).forEach(provider => {
            const item = document.createElement("option");
            item.value = provider.code;
            item.textContent = provider.label;
            providerSelect.appendChild(item);
        });
    }
    updatePaymentMethodFields();
}

function updatePaymentMethodFields() {
    const isMobileMoney = getSelectedPaymentMethod() === "MOBILE_MONEY";
    document.getElementById("cashPaymentFields")?.classList.toggle("hidden", isMobileMoney);
    document.getElementById("mobileMoneyFields")?.classList.toggle("hidden", !isMobileMoney);
    const button = document.getElementById("completeSaleButton");
    if (button)
        button.textContent = isMobileMoney ? "REQUEST MOBILE MONEY PAYMENT" : "COMPLETE SALE";
}

async function completeSale() {

    if (!currentUser || !salesInventoryRoles.includes(currentUser.role))
        return;

    if (cart.length === 0) {
        showToast("Please add products to the sale.", "error");
        return;
    }

    if (!cartIsAvailable())
        return;

    const total = getCartTotal();
    const customerPhone = document.getElementById("customerPhone").value.trim();
    const button = document.getElementById("completeSaleButton");

    if (getSelectedPaymentMethod() === "MOBILE_MONEY") {
        const phone = document.getElementById("momoPhone").value.trim() || customerPhone;
        const provider = document.getElementById("momoProvider").value;
        if (!/^\+?[0-9 ]{9,16}$/.test(phone)) {
            showToast("Enter the customer’s mobile-money number, for example 0788123456.", "error");
            document.getElementById("momoPhone").focus();
            return;
        }
        if (!Number.isInteger(total) || total < 1) {
            showToast("Mobile-money payments must be a whole amount.", "error");
            return;
        }

        setButtonLoading(button, true, "Waiting for payment…");
        try {
            const payment = await collectMobileMoney(total, phone, provider);
            if (!payment)
                return;
            if (!cartIsAvailable()) {
                showToast("The payment was received, but stock changed while waiting. Ask the Business Owner to reconcile payment " +
                    String(payment.depositId).slice(0, 8).toUpperCase() + ".", "warning");
                return;
            }
            await recordSale({
                paymentMethod: "MOBILE_MONEY",
                paymentReference: payment.depositId,
                paymentProvider: payment.providerLabel,
                paid: total,
                customerPhone: customerPhone || phone
            });
        } finally {
            setButtonLoading(button, false);
            updatePaymentMethodFields();
        }
        return;
    }

    const paid = Number(document.getElementById("amountPaid").value);
    if (!Number.isFinite(paid) || paid < total) {
        showToast("Amount paid is not enough.", "error");
        return;
    }

    setButtonLoading(button, true, "Saving sale…");
    try {
        await recordSale({ paymentMethod: "CASH", paid, customerPhone });
    } finally {
        setButtonLoading(button, false);
        updatePaymentMethodFields();
    }
}

function cartIsAvailable() {
    const cashierInventory = getCashierInventory();
    const unavailableItem = cart.find(item => {
        const product = cashierInventory.find(stockItem => stockItem.id === item.productId);
        return !product || product.quantity < item.quantity;
    });
    if (unavailableItem) {
        showToast(`Not enough personal stock for ${unavailableItem.name}.`, "error");
        return false;
    }
    return true;
}

async function recordSale(payment) {
    const cashierInventory = getCashierInventory();
    const total = getCartTotal();
    const previousQuantities = new Map();

    cart.forEach(item => {
        const product = cashierInventory.find(p => p.id === item.productId);
        if (product) {
            if (!previousQuantities.has(product))
                previousQuantities.set(product, product.quantity);
            product.quantity -= item.quantity;
        }
    });

    const sale = {
        id: Date.now(),
        cashier: currentUser.name,
        cashierUsername: currentUser.username,
        customerPhone: payment.customerPhone,
        items: JSON.parse(JSON.stringify(cart)),
        total,
        paid: payment.paid,
        change: payment.paid - total,
        paymentMethod: payment.paymentMethod,
        date: new Date().toLocaleString(),
        dateKey: todayKey()
    };
    if (payment.paymentReference) {
        sale.paymentReference = payment.paymentReference;
        sale.paymentProvider = payment.paymentProvider;
    }

    sales.push(sale);
    const activityCount = activityLog.length;
    logActivity(
        "SALE_COMPLETED",
        `${currentUser.name} completed a ${payment.paymentMethod === "MOBILE_MONEY" ? "mobile-money" : "cash"} sale of ${money(sale.total)}`
    );

    const saved = await saveAllData();
    if (!saved) {
        // The server refused the sale: undo the local changes so screens stay accurate.
        previousQuantities.forEach((quantity, product) => {
            product.quantity = quantity;
        });
        sales.splice(sales.indexOf(sale), 1);
        activityLog.splice(activityCount);
        refreshStockPages();
        return false;
    }

    cart = [];
    document.getElementById("amountPaid").value = "";
    document.getElementById("customerPhone").value = "";
    document.getElementById("momoPhone").value = "";
    renderCart();
    refreshStockPages();

    if (!ownProductShopRoles.includes(currentUser.role)) {
        generateReceipt(sale);
        showPage("receiptPage");
    }

    showToast(payment.paymentMethod === "MOBILE_MONEY"
        ? "Mobile-money payment received. Sale completed."
        : "Sale completed successfully.");
    return true;
}

/* ---------- Mobile-money payment dialog ---------- */

function setPaymentDialog(state, title, message) {
    const icon = document.getElementById("paymentStatusIcon");
    icon.dataset.state = state;
    icon.textContent = state === "success" ? "✓" : state === "error" ? "!" : "";
    document.getElementById("paymentModalTitle").textContent = title;
    document.getElementById("paymentModalMessage").textContent = message;
    const finished = state === "success" || state === "error";
    document.getElementById("paymentCancelButton").classList.toggle("hidden", finished);
    document.getElementById("paymentDoneButton").classList.toggle("hidden", !finished);
}

function collectMobileMoney(amount, phone, provider) {
    const modal = document.getElementById("paymentModal");
    const checkButton = document.getElementById("paymentCheckButton");
    const cancelButton = document.getElementById("paymentCancelButton");
    const doneButton = document.getElementById("paymentDoneButton");

    document.getElementById("paymentSummaryAmount").textContent = money(amount);
    document.getElementById("paymentSummaryPhone").textContent = phone;
    document.getElementById("paymentSummaryProvider").textContent =
        document.getElementById("momoProvider").selectedOptions[0]?.textContent || "Detect automatically";
    checkButton.classList.add("hidden");
    setPaymentDialog("waiting", "Sending payment request…", "Connecting to the mobile-money provider.");
    modal.classList.remove("hidden");

    return new Promise(resolve => {
        let depositId = "";
        let stopped = false;
        let timer = null;
        const startedAt = Date.now();

        const finish = result => {
            stopped = true;
            clearTimeout(timer);
            checkButton.onclick = cancelButton.onclick = doneButton.onclick = null;
            modal.classList.add("hidden");
            resolve(result);
        };

        const showResult = payment => {
            if (payment.status === "COMPLETED") {
                stopped = true;
                setPaymentDialog("success", "Payment received", `${money(payment.amount)} was paid from ${payment.phone} (${payment.providerLabel}).`);
                doneButton.textContent = "Complete sale";
                doneButton.onclick = () => finish(payment);
                doneButton.focus();
                return true;
            }
            if (payment.status === "FAILED") {
                stopped = true;
                setPaymentDialog("error", "Payment not completed", payment.failureMessage || "The payment failed.");
                doneButton.textContent = "Close";
                doneButton.onclick = () => finish(null);
                doneButton.focus();
                return true;
            }
            return false;
        };

        const poll = async () => {
            if (stopped)
                return;
            try {
                const result = await window.backendRequest(`payments/deposits/${encodeURIComponent(depositId)}`);
                if (showResult(result.payment))
                    return;
            } catch (error) {
                console.error("Payment status check failed:", error);
            }
            if (Date.now() - startedAt > 3 * 60 * 1000) {
                setPaymentDialog("waiting", "Still waiting for the customer",
                    "The customer has not approved yet. Ask them to check their phone, then check again. If they approve later, the payment appears under Mobile Money.");
                checkButton.classList.remove("hidden");
                return;
            }
            timer = setTimeout(poll, 4000);
        };

        checkButton.onclick = () => {
            checkButton.classList.add("hidden");
            setPaymentDialog("waiting", "Checking payment…", "Asking the provider for the latest status.");
            poll();
        };
        cancelButton.onclick = async () => {
            if (depositId && !(await confirmDialog("If the customer approves later, the money is still received and appears under Mobile Money, but this sale will not be recorded.", { title: "Stop waiting for payment?", confirmLabel: "Stop waiting", cancelLabel: "Keep waiting" })))
                return;
            // The payment may have finished while the dialog was open.
            if (stopped)
                return;
            finish(null);
        };

        window.backendRequest("payments/deposits", {
            method: "POST",
            body: { amount, phone, provider }
        }).then(result => {
            depositId = result.payment.depositId;
            if (showResult(result.payment))
                return;
            setPaymentDialog("waiting", "Waiting for customer approval",
                `Ask the customer to approve ${money(amount)} on their phone (${result.payment.phone}) with their mobile-money PIN.`);
            timer = setTimeout(poll, 4000);
        }).catch(error => {
            setPaymentDialog("error", "Payment could not start", error.message);
            doneButton.textContent = "Close";
            doneButton.onclick = () => finish(null);
        });
    });
}

/* ---------- Mobile-money payments page ---------- */

let paymentsCache = [];

async function renderPaymentsPage() {
    const table = document.getElementById("paymentsTable");
    const summary = document.getElementById("paymentsSummary");
    if (!table)
        return;
    table.innerHTML = '<tr><td colspan="8" class="table-state">Loading payments…</td></tr>';
    try {
        const result = await window.backendRequest("payments");
        paymentsCache = result.payments || [];
        filterPaymentsTable();
        const completed = paymentsCache.filter(payment => payment.status === "COMPLETED");
        summary.textContent = completed.length
            ? `${completed.length} received · ${money(completed.reduce((sum, payment) => sum + payment.amount, 0))} in total`
            : "";
    } catch (error) {
        table.innerHTML = `<tr><td colspan="8" class="table-state error">${safe(error.message)} <button type="button" class="action-button" onclick="renderPaymentsPage()">Retry</button></td></tr>`;
    }
}

function filterPaymentsTable() {
    const table = document.getElementById("paymentsTable");
    const status = document.getElementById("paymentsStatusFilter").value;
    const search = document.getElementById("paymentsSearch").value.trim().toLowerCase();
    const statusLabels = {
        COMPLETED: "Received",
        FAILED: "Failed",
        PROCESSING: "Waiting for customer",
        PENDING: "Checking"
    };
    const rows = paymentsCache.filter(payment =>
        (!status || payment.status === status) &&
        (!search || [payment.cashier, payment.phone, payment.depositId, payment.providerLabel]
            .some(value => String(value || "").toLowerCase().includes(search)))
    );

    if (!rows.length) {
        table.innerHTML = `<tr><td colspan="8" class="table-state">${paymentsCache.length ? "No payments match your filters." : "No mobile-money payments yet."}</td></tr>`;
        return;
    }

    table.innerHTML = rows.map(payment => `
        <tr>
            <td>${safe(new Date(String(payment.createdAt).replace(" ", "T")).toLocaleString())}</td>
            <td>${safe(payment.cashier)}</td>
            <td>${safe(payment.phone)}</td>
            <td>${safe(payment.providerLabel)}</td>
            <td>${money(payment.amount)}</td>
            <td><span class="payment-status ${safe(String(payment.status).toLowerCase())}">${safe(statusLabels[payment.status] || payment.status)}</span>
                ${payment.failureMessage ? `<small class="payment-failure">${safe(payment.failureMessage)}</small>` : ""}</td>
            <td>${payment.saleId ? "Linked to sale" : payment.status === "COMPLETED" ? '<span class="payment-unlinked">Not linked — reconcile</span>' : "—"}</td>
            <td><code>${safe(String(payment.depositId).slice(0, 8).toUpperCase())}</code></td>
        </tr>
    `).join("");
}

/* =========================================================
   TOASTS
========================================================= */

const MAX_TOASTS = 4;

function showToast(message, type = "success") {
    let region = document.getElementById("toastRegion");
    if (!region) {
        region = document.createElement("div");
        region.id = "toastRegion";
        region.className = "toast-region";
        document.body.appendChild(region);
    }
    const text = String(message ?? "");
    // Show the same message once, even if it is triggered repeatedly.
    for (const existing of region.querySelectorAll(".toast:not(.leaving)")) {
        if (existing.dataset.message === text && existing.classList.contains(type))
            existing.remove();
    }
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.dataset.message = text;
    toast.textContent = text;
    // Errors and warnings interrupt screen readers; confirmations wait their turn.
    toast.setAttribute("role", type === "success" ? "status" : "alert");
    toast.title = "Click to dismiss";

    const dismiss = () => {
        if (toast.classList.contains("leaving"))
            return;
        clearTimeout(timer);
        toast.classList.add("leaving");
        toast.addEventListener("animationend", () => toast.remove(), { once: true });
        setTimeout(() => toast.remove(), 600);
    };
    toast.addEventListener("click", dismiss);

    region.appendChild(toast);
    const visible = region.querySelectorAll(".toast:not(.leaving)");
    for (let i = 0; i < visible.length - MAX_TOASTS; i++)
        visible[i].remove();

    // Long messages and problems stay up longer so they can be read.
    const base = type === "success" ? 3800 : 6000;
    let timer = setTimeout(dismiss, Math.min(12000, base + text.length * 40));
    toast.addEventListener("mouseenter", () => clearTimeout(timer));
    toast.addEventListener("mouseleave", () => {
        clearTimeout(timer);
        timer = setTimeout(dismiss, 2500);
    });
}

/* =========================================================
   IN-APP DIALOGS
   Replacements for window.confirm() and window.prompt().
========================================================= */

let dialogCount = 0;

/**
 * Opens a dialog with optional input fields. Resolves with an object of the
 * trimmed field values when submitted, or null on Cancel, Escape or a click
 * outside. validate(values) may return an error message to keep it open.
 *
 * Field: { name, label, type, value, inputMode, autocomplete, min, max, step, maxLength }
 */
function formDialog(options = {}) {
    const {
        title = "Are you sure?",
        message = "",
        fields = [],
        confirmLabel = "Confirm",
        cancelLabel = "Cancel",
        danger = false,
        validate = null
    } = options;
    const id = `appDialog${++dialogCount}`;

    return new Promise(resolve => {
        const previousFocus = document.activeElement;
        const modal = document.createElement("div");
        modal.className = "modal app-dialog-modal";

        const form = document.createElement("form");
        form.className = "modal-content app-dialog";
        form.noValidate = true;
        form.setAttribute("role", fields.length ? "dialog" : "alertdialog");
        form.setAttribute("aria-modal", "true");
        form.setAttribute("aria-labelledby", `${id}Title`);

        const heading = document.createElement("h2");
        heading.id = `${id}Title`;
        heading.textContent = title;
        form.appendChild(heading);

        if (message) {
            const text = document.createElement("p");
            text.id = `${id}Message`;
            text.textContent = message;
            form.setAttribute("aria-describedby", text.id);
            form.appendChild(text);
        }

        const inputs = fields.map((field, index) => {
            const label = document.createElement("label");
            label.htmlFor = `${id}Field${index}`;
            label.textContent = field.label;
            const input = document.createElement("input");
            input.id = label.htmlFor;
            input.name = field.name;
            input.type = field.type || "text";
            input.value = field.value ?? "";
            input.autocomplete = field.autocomplete || "off";
            for (const attribute of ["inputMode", "min", "max", "step", "maxLength"]) {
                if (field[attribute] !== undefined)
                    input[attribute] = field[attribute];
            }
            form.append(label, input);
            return input;
        });

        const error = document.createElement("p");
        error.className = "form-message error hidden";
        error.setAttribute("role", "alert");
        form.appendChild(error);

        const actions = document.createElement("div");
        actions.className = "modal-actions";
        const cancelButton = document.createElement("button");
        cancelButton.type = "button";
        cancelButton.className = "secondary-button";
        cancelButton.textContent = cancelLabel;
        const confirmButton = document.createElement("button");
        confirmButton.type = "submit";
        confirmButton.className = danger ? "danger-button" : "primary-button";
        confirmButton.textContent = confirmLabel;
        actions.append(cancelButton, confirmButton);
        form.appendChild(actions);
        modal.appendChild(form);

        let settled = false;
        const close = result => {
            if (settled)
                return;
            settled = true;
            document.removeEventListener("keydown", onKeydown, true);
            modal.remove();
            if (previousFocus && document.contains(previousFocus))
                previousFocus.focus();
            resolve(result);
        };
        const onKeydown = event => {
            // Only the topmost dialog reacts.
            const open = document.querySelectorAll(".app-dialog-modal");
            if (modal !== open[open.length - 1])
                return;
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                close(null);
            } else if (event.key === "Tab") {
                // Keep focus inside the dialog.
                const focusable = [...inputs, cancelButton, confirmButton];
                const index = focusable.indexOf(document.activeElement);
                const next = event.shiftKey
                    ? (index <= 0 ? focusable.length - 1 : index - 1)
                    : (index === -1 || index === focusable.length - 1 ? 0 : index + 1);
                event.preventDefault();
                focusable[next].focus();
            }
        };

        form.addEventListener("submit", event => {
            event.preventDefault();
            const values = {};
            inputs.forEach(input => {
                values[input.name] = input.type === "password" ? input.value : input.value.trim();
            });
            const problem = validate ? validate(values) : null;
            if (problem) {
                error.textContent = problem;
                // Restart the shake animation on repeated errors.
                error.classList.add("hidden");
                void error.offsetWidth;
                error.classList.remove("hidden");
                return;
            }
            close(values);
        });
        cancelButton.addEventListener("click", () => close(null));
        modal.addEventListener("click", event => {
            if (event.target === modal)
                close(null);
        });
        document.addEventListener("keydown", onKeydown, true);

        document.body.appendChild(modal);
        if (inputs.length) {
            inputs[0].focus();
            inputs[0].select?.();
        } else {
            // Destructive actions start on Cancel so Enter does not delete by accident.
            (danger ? cancelButton : confirmButton).focus();
        }
    });
}

/** In-app replacement for window.confirm(). Resolves true or false. */
async function confirmDialog(message, options = {}) {
    return (await formDialog({ ...options, message, fields: [] })) !== null;
}

/** Validation helper for whole-number quantity fields. */
function positiveWholeNumberError(value) {
    return /^[0-9]+$/.test(value) && Number(value) > 0 ? null : "Enter a whole number greater than zero.";
}

/* =========================================================
   SECURITY: TWO-STEP VERIFICATION
========================================================= */

let securityModalRequired = false;

function openSecurityModal(options = {}) {
    securityModalRequired = Boolean(options.required);
    const modal = document.getElementById("securityModal");
    document.getElementById("securityRequiredNotice").classList.toggle("hidden", !securityModalRequired);
    document.getElementById("securityCloseButton").classList.toggle("hidden", securityModalRequired);
    document.getElementById("securityTestSection").classList.toggle("hidden", currentUser?.role !== "IT" || securityModalRequired);
    resetSecuritySetup();
    renderSecurityStatus();
    modal.classList.remove("hidden");
}

function closeSecurityModal() {
    if (securityModalRequired)
        return;
    document.getElementById("securityModal").classList.add("hidden");
    resetSecuritySetup();
}

function renderSecurityStatus() {
    const method = currentUser?.twoFactorMethod || "none";
    const labels = {
        none: "Off",
        totp: "On — authenticator app",
        sms: "On — SMS code",
        email: "On — email code"
    };
    const status = document.getElementById("securityStatus");
    status.textContent = labels[method] || "Off";
    status.className = `security-status ${method === "none" ? "off" : "on"}`;
    document.getElementById("securityDisableButton").classList.toggle("hidden", method === "none");

    const available = window.appConfig?.twoFactor || { totp: true };
    document.querySelectorAll("[data-2fa-method]").forEach(button => {
        const option = button.dataset["2faMethod"];
        const enabled = available[option] !== false;
        button.disabled = !enabled;
        button.title = enabled ? "" : "Not configured on this server";
        button.classList.toggle("current", option === method);
    });
}

function resetSecuritySetup() {
    document.getElementById("securitySetupStep").classList.add("hidden");
    document.getElementById("securityChooseStep").classList.remove("hidden");
    document.getElementById("securityPassword").value = "";
    document.getElementById("securityCode").value = "";
    document.getElementById("securityTotpDetails").classList.add("hidden");
    showSecurityMessage("");
}

function showSecurityMessage(message, type = "error") {
    const element = document.getElementById("securityMessage");
    element.textContent = message || "";
    element.className = `form-message ${type}`;
    element.classList.toggle("hidden", !message);
}

async function startTwoFactorSetup(method) {
    const password = document.getElementById("securityPassword").value;
    if (!password) {
        showSecurityMessage("Enter your current password first.");
        document.getElementById("securityPassword").focus();
        return;
    }
    const button = document.querySelector(`[data-2fa-method="${method}"]`);
    setButtonLoading(button, true, "Starting…");
    try {
        const result = await window.backendRequest("auth/2fa/setup", {
            method: "POST",
            body: { method, password }
        });
        document.getElementById("securityChooseStep").classList.add("hidden");
        document.getElementById("securitySetupStep").classList.remove("hidden");
        const totp = method === "totp";
        document.getElementById("securityTotpDetails").classList.toggle("hidden", !totp);
        if (totp) {
            document.getElementById("securityTotpSecret").textContent = result.secret;
            const link = document.getElementById("securityTotpLink");
            link.href = result.otpauthUri;
            document.getElementById("securitySetupHint").textContent =
                "Add this key to Google Authenticator, Microsoft Authenticator or Authy (choose “Enter a setup key”, time-based), then enter the 6-digit code it shows.";
        } else {
            document.getElementById("securitySetupHint").textContent =
                `We sent a 6-digit code to ${result.destination}. Enter it below to turn on ${method === "sms" ? "SMS" : "email"} codes.`;
        }
        showSecurityMessage("");
        document.getElementById("securityCode").focus();
    } catch (error) {
        showSecurityMessage(error.message);
    } finally {
        setButtonLoading(button, false);
        renderSecurityStatus();
    }
}

async function confirmTwoFactorSetup(event) {
    event?.preventDefault();
    const code = document.getElementById("securityCode").value.replace(/\s+/g, "");
    if (!/^[0-9]{6}$/.test(code)) {
        showSecurityMessage("Enter the 6-digit code.");
        return;
    }
    const button = document.getElementById("securityConfirmButton");
    setButtonLoading(button, true, "Verifying…");
    try {
        const result = await window.backendRequest("auth/2fa/enable", {
            method: "POST",
            body: { code }
        });
        currentUser = Object.assign(currentUser || {}, result.user);
        resetSecuritySetup();
        renderSecurityStatus();
        if (securityModalRequired) {
            securityModalRequired = false;
            document.getElementById("securityModal").classList.add("hidden");
            await finishSignIn({ user: currentUser, config: window.appConfig });
        }
        showToast("Two-step verification is on.");
    } catch (error) {
        showSecurityMessage(error.message);
    } finally {
        setButtonLoading(button, false);
    }
}

async function disableTwoFactor() {
    const password = document.getElementById("securityPassword").value;
    if (!password) {
        showSecurityMessage("Enter your current password to turn off two-step verification.");
        document.getElementById("securityPassword").focus();
        return;
    }
    if (!(await confirmDialog("Your account will be protected by your password only.", { title: "Turn off two-step verification?", confirmLabel: "Turn off", danger: true })))
        return;
    try {
        const result = await window.backendRequest("auth/2fa/disable", {
            method: "POST",
            body: { password }
        });
        currentUser = Object.assign(currentUser, result.user);
        resetSecuritySetup();
        renderSecurityStatus();
        showToast("Two-step verification is off.", "warning");
    } catch (error) {
        showSecurityMessage(error.message);
    }
}

async function sendTestNotification(channel) {
    const input = document.getElementById(channel === "sms" ? "securityTestPhone" : "securityTestEmail");
    const to = input.value.trim();
    if (!to) {
        input.focus();
        return;
    }
    const button = document.getElementById(channel === "sms" ? "securityTestSmsButton" : "securityTestEmailButton");
    setButtonLoading(button, true, "Sending…");
    try {
        await window.backendRequest("notifications/test", { method: "POST", body: { channel, to } });
        showToast(`Test ${channel === "sms" ? "SMS" : "email"} sent to ${to}.`);
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        setButtonLoading(button, false);
    }
}

let waiterCart = [];

function getWaiterAvailableProducts() {
    const availableProducts = new Map();
    const cashierStock = workers
        .filter(worker => normalizeRoleCode(worker.role) === "CASHIER")
        .flatMap(worker =>
            cashierInventories[getCashierInventoryKey(worker.username, worker.name)] || []
        );

    cashierStock.forEach(product => {
        const quantity = Number(product.quantity) || 0;
        if (quantity <= 0) return;

        const key = String(product.id);
        const existing = availableProducts.get(key);
        if (existing) {
            existing.quantity += quantity;
        } else {
            availableProducts.set(key, { ...product, quantity });
        }
    });

    return Array.from(availableProducts.values());
}

function loadWaiterProducts() {
    const select = document.getElementById("waiterProduct");
    if (!select) return;
    select.innerHTML = '<option value="">Select Product</option>';
    const availableProducts = getWaiterAvailableProducts();
    if (!availableProducts.length) {
        const option = document.createElement("option");
        option.disabled = true;
        option.textContent = "No products in cashier stock";
        select.appendChild(option);
        return;
    }

    availableProducts.forEach(product => {
        const option = document.createElement("option");
        option.value = product.id;
        option.textContent = `${product.name} - ${money(product.price)}`;
        select.appendChild(option);
    });
}

function showWaiterSelectedProduct() {
    const productId = document.getElementById("waiterProduct").value;
    const product = getWaiterAvailableProducts().find(item => String(item.id) === productId);
    document.getElementById("waiterSelectedProductName").textContent = product ? product.name : "No product selected";
    document.getElementById("waiterSelectedProductPrice").textContent = product ? money(product.price) : "0 RWF";
}

function increaseWaiterQuantity() {
    const input = document.getElementById("waiterQuantity");
    input.value = (Number(input.value) || 1) + 1;
}

function decreaseWaiterQuantity() {
    const input = document.getElementById("waiterQuantity");
    input.value = Math.max(1, (Number(input.value) || 1) - 1);
}

function renderWaiterCart() {
    const element = document.getElementById("waiterCart");
    if (!element) return;
    element.innerHTML = waiterCart.length ? waiterCart.map((item, index) =>
        `<div class="cart-item"><div><b>${safe(item.name)}</b><br>${safe(item.quantity)} × ${money(item.price)}</div>
        <div><b>${money(item.price * item.quantity)}</b><br><button type="button" class="cart-remove" onclick="removeWaiterCartItem(${jsArg(index)})">Remove</button></div></div>`
    ).join("") : "<p>No products selected.</p>";
    document.getElementById("waiterOrderTotal").textContent = money(waiterCart.reduce((sum, item) => sum + item.price * item.quantity, 0));
}

function addProductToWaiterOrder() {
    const productId = document.getElementById("waiterProduct").value;
    const product = getWaiterAvailableProducts().find(item => String(item.id) === productId);
    const quantity = Number(document.getElementById("waiterQuantity").value);
    if (!product || !Number.isInteger(quantity) || quantity < 1 || quantity > Number(product.quantity)) {
        showToast("Select an available product and valid quantity.", "error");
        return;
    }
    const existing = waiterCart.find(item => String(item.productId) === String(product.id));
    if (existing) {
        if (existing.quantity + quantity > Number(product.quantity)) {
            showToast("Not enough stock available.", "error");
            return;
        }
        existing.quantity += quantity;
    } else {
        waiterCart.push({ productId: product.id, name: product.name, price: product.price, quantity });
    }
    renderWaiterCart();
}

function removeWaiterCartItem(index) {
    waiterCart.splice(index, 1);
    renderWaiterCart();
}

function submitWaiterOrder() {
    if (!currentUser || currentUser.role !== "WAITER") return;
    if (!waiterCart.length) {
        showToast("Add at least one product to the order.", "error");
        return;
    }
    const order = {
        id: Date.now(),
        waiter: currentUser.name,
        waiterUsername: currentUser.username,
        customerName: document.getElementById("waiterCustomerName").value.trim() || "Walk-in Client",
        customerPhone: document.getElementById("waiterCustomerPhone").value.trim(),
        tableNumber: document.getElementById("waiterTableNumber").value.trim(),
        items: JSON.parse(JSON.stringify(waiterCart)),
        total: waiterCart.reduce((sum, item) => sum + item.price * item.quantity, 0),
        status: "UNPAID",
        date: new Date().toLocaleString(),
        dateKey: todayKey()
    };
    purchaseOrders.push(order);
    saveAllData();
    generatePurchaseOrderReceipt(order);
    waiterCart = [];
    document.getElementById("waiterCustomerName").value = "";
    document.getElementById("waiterCustomerPhone").value = "";
    document.getElementById("waiterTableNumber").value = "";
    renderWaiterCart();
    renderWaiterOrders();
    showPage("receiptPage");
    showToast("Purchase order sent to the cashier.", "success");
}

function renderWaiterOrders() {
    const element = document.getElementById("waiterOrdersTable");
    if (!element || !currentUser) return;
    const orders = purchaseOrders.filter(order => order.waiterUsername === currentUser.username);
    element.innerHTML = `<table><thead><tr><th>Date</th><th>Client</th><th>Table</th><th>Total</th><th>Status</th><th>Action</th></tr></thead><tbody>${
        orders.length ? orders.map(order => `<tr><td>${safe(order.date)}</td><td>${safe(order.customerName)}</td><td>${safe(order.tableNumber || "—")}</td><td>${money(order.total)}</td><td><span class="status ${order.status === "APPROVED" ? "approved" : "pending"}">${safe(order.status)}</span></td><td><button type="button" class="action-button edit" onclick="printPurchaseOrder(${jsArg(order.id)})">Print Bon</button></td></tr>`).join("") :
        '<tr><td colspan="6">No purchase orders yet.</td></tr>'}</tbody></table>`;
}

function renderCashierOrders() {
    const element = document.getElementById("cashierOrdersTable");
    if (!element) return;
    element.innerHTML = `<table><thead><tr><th>Date</th><th>Waiter</th><th>Client</th><th>Items</th><th>Total</th><th>Status</th><th>Payment</th></tr></thead><tbody>${
        purchaseOrders.length ? purchaseOrders.map(order => `<tr><td>${safe(order.date)}</td><td>${safe(order.waiter)}</td><td>${safe(order.customerName)}</td><td>${order.items.map(item => `${safe(item.name)} × ${safe(item.quantity)}`).join("<br>")}</td><td>${money(order.total)}</td><td><span class="status ${order.status === "APPROVED" ? "approved" : "pending"}">${safe(order.status)}</span></td><td>${order.status === "APPROVED" ? `Paid ${money(order.paid)}` : `<input id="orderPaid-${safe(order.id)}" type="number" min="${safe(order.total)}" placeholder="Amount paid"><button type="button" class="action-button increase" onclick="approvePurchaseOrder(${jsArg(order.id)})">Approve</button>`}</td></tr>`).join("") :
        '<tr><td colspan="7">No waiter orders.</td></tr>'}</tbody></table>`;
}

function approvePurchaseOrder(orderId) {
    if (!currentUser || currentUser.role !== "CASHIER") return;
    const order = purchaseOrders.find(item => item.id === orderId);
    if (!order || order.status === "APPROVED") return;
    const paid = Number(document.getElementById(`orderPaid-${orderId}`).value);
    if (!Number.isFinite(paid) || paid < order.total) {
        showToast("The cashier must record full payment before approving the order.", "error");
        return;
    }
    const inventory = getCashierInventory();
    const unavailable = order.items.find(item => {
        const stockItem = inventory.find(stock => stock.id === item.productId);
        return !stockItem || Number(stockItem.quantity) < item.quantity;
    });
    if (unavailable) {
        showToast(`Not enough cashier stock for ${unavailable.name}.`, "error");
        return;
    }
    order.items.forEach(item => {
        const stockItem = inventory.find(stock => stock.id === item.productId);
        stockItem.quantity -= item.quantity;
    });
    order.status = "APPROVED";
    order.paid = paid;
    order.change = paid - order.total;
    order.cashier = currentUser.name;
    order.approvedAt = new Date().toLocaleString();
    sales.push({
        id: Date.now(),
        cashier: currentUser.name,
        cashierUsername: currentUser.username,
        waiter: order.waiter,
        waiterUsername: order.waiterUsername,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        items: order.items,
        total: order.total,
        paid,
        change: order.change,
        date: order.approvedAt,
        dateKey: todayKey(),
        purchaseOrderId: order.id
    });
    logActivity("PURCHASE_ORDER_APPROVED", `${currentUser.name} approved waiter order ${order.id} after payment.`);
    saveAllData();
    generateReceipt(sales[sales.length - 1]);
    renderCashierOrders();
    refreshStockPages();
    showToast("Order paid and approved.", "success");
}

function printPurchaseOrder(orderId) {
    const order = purchaseOrders.find(item => item.id === orderId);
    if (!order) return;
    generatePurchaseOrderReceipt(order);
    showPage("receiptPage");
}

function generatePurchaseOrderReceipt(order) {
    generateReceipt({
        id: order.id,
        date: order.date,
        cashier: order.status === "APPROVED" ? order.cashier : "Pending cashier approval",
        waiter: order.waiter,
        tableNumber: order.tableNumber,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        total: order.total,
        paid: order.status === "APPROVED" ? order.paid : 0,
        change: order.status === "APPROVED" ? order.change : 0,
        items: order.items,
        isPurchaseOrder: true
    });
}

/* =========================================================
   RECEIPT
========================================================= */

function generateReceipt(sale) {

    document
        .getElementById(
            "receiptBarName"
        )
        .textContent =
        business.name;


    document
        .getElementById(
            "receiptBarLocation"
        )
        .textContent =
        business.location;


    document
        .getElementById(
            "receiptBarPhone"
        )
        .textContent =
        business.phone;


    document
        .getElementById(
            "receiptNumber"
        )
        .textContent =
        (sale.isPurchaseOrder ? "BON-" : "REC-") + sale.id;


    document
        .getElementById(
            "receiptDate"
        )
        .textContent =
        sale.date;


    document
        .getElementById(
            "receiptCashier"
        )
        .textContent =
        sale.cashier;


    document
        .getElementById(
            "receiptCustomer"
        )
        .textContent =
        sale.customerName || sale.customerPhone || "Walk-in Customer";

    document.getElementById("receiptSubtitle").textContent =
        sale.isPurchaseOrder ? "BON DE COMMANDE" : "RECEIPT";
    document.getElementById("receiptWaiter").textContent =
        sale.waiter || "—";
    document.getElementById("receiptTable").textContent =
        sale.tableNumber || "—";


    document
        .getElementById(
            "receiptTotal"
        )
        .textContent =
        money(sale.total);


    document
        .getElementById(
            "receiptPaid"
        )
        .textContent =
        sale.isPurchaseOrder && !sale.paid ? "UNPAID" : money(sale.paid);


    document
        .getElementById(
            "receiptChange"
        )
        .textContent =
        sale.isPurchaseOrder && !sale.paid ? "—" : money(sale.change);

    const receiptMethod = document.getElementById("receiptPaymentMethod");
    if (receiptMethod) {
        receiptMethod.textContent = sale.paymentMethod === "MOBILE_MONEY"
            ? `Mobile Money${sale.paymentProvider ? ` (${sale.paymentProvider})` : ""}`
            : sale.isPurchaseOrder && !sale.paid ? "—" : "Cash";
    }
    const receiptReference = document.getElementById("receiptPaymentReferenceRow");
    if (receiptReference) {
        receiptReference.classList.toggle("hidden", !sale.paymentReference);
        document.getElementById("receiptPaymentReference").textContent =
            sale.paymentReference ? String(sale.paymentReference).slice(0, 8).toUpperCase() : "";
    }


    const items =
        document.getElementById(
            "receiptItems"
        );


    items.innerHTML = "";


    sale.items.forEach(item => {

        const div =
            document.createElement(
                "div"
            );


        div.className =
            "receipt-item";


        div.innerHTML = `

            <span>
                ${safe(item.name)}
                × ${safe(item.quantity)}
            </span>

            <strong>
                ${money(
            item.price *
            item.quantity
        )}
            </strong>

        `;


        items.appendChild(div);

    });


    /*
       Business logo
    */

    const logo =
        document.getElementById(
            "receiptLogo"
        );


    const defaultLogo =
        document.getElementById(
            "receiptDefaultLogo"
        );


    if (business.logo) {

        logo.src =
            business.logo;

        logo.classList.remove(
            "hidden"
        );

        defaultLogo.classList.add(
            "hidden"
        );

    }

    else {

        logo.classList.add(
            "hidden"
        );

        defaultLogo.classList.remove(
            "hidden"
        );

    }

}


/* =========================================================
   PRINT RECEIPT
========================================================= */

function printReceipt() {

    window.print();

}


/* =========================================================
   IT USER MANAGEMENT
========================================================= */

function renderUsers() {

    const table =
        document.getElementById(
            "usersTable"
        );

    if (!table)
        return;

    table.innerHTML = "";

    const appendUserRow = (account, role, phone, image, isBuiltIn) => {
        const row = document.createElement("tr");

        const photoCell = document.createElement("td");
        if (image) {
            const photo = document.createElement("img");
            photo.src = image;
            photo.alt = `${account.name} profile`;
            photo.width = 50;
            photo.height = 50;
            photo.style.borderRadius = "50%";
            photo.style.objectFit = "cover";
            photoCell.appendChild(photo);
        } else {
            photoCell.textContent = "System";
        }

        const nameCell = document.createElement("td");
        nameCell.textContent = account.name;

        const phoneCell = document.createElement("td");
        phoneCell.textContent = phone || "-";

        const roleCell = document.createElement("td");
        roleCell.textContent = getRoleName(role) || role;

        const accessCell = document.createElement("td");
        const lockedUntil = account.lockedUntil ? new Date(account.lockedUntil) : null;
        const isLocked = Boolean(lockedUntil && lockedUntil.getTime() > Date.now());
        if (isLocked) {
            const badge = document.createElement("span");
            badge.className = "status rejected";
            badge.textContent = "Locked";
            accessCell.appendChild(badge);
            accessCell.append(` until ${lockedUntil.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
        } else {
            accessCell.textContent = "Active";
        }

        const actionCell = document.createElement("td");

        if (isLocked) {
            const unlockButton = document.createElement("button");
            unlockButton.className = "action-button edit";
            unlockButton.textContent = "Unlock";
            unlockButton.onclick = () => unlockUserAccount(account, unlockButton);
            actionCell.appendChild(unlockButton);
        }

        const resetButton = document.createElement("button");
        resetButton.className = "action-button edit";
        resetButton.textContent = "Reset Password";
        resetButton.onclick = () => resetUserPassword(account.username);
        actionCell.appendChild(resetButton);

        if (!isBuiltIn && !isProtectedAccount(account)) {
            const deleteButton = document.createElement("button");
            deleteButton.className = "action-button remove";
            deleteButton.textContent = "Delete";
            deleteButton.onclick = () => deleteWorker(account.id);
            actionCell.appendChild(deleteButton);
        }

        [photoCell, nameCell, phoneCell, roleCell, accessCell, actionCell]
            .forEach(cell => row.appendChild(cell));
        table.appendChild(row);
    };

    defaultUsers.forEach(user => appendUserRow(user, user.role, "", "", true));
    workers.forEach(worker => {
        const roleCodes = {
            OWNER: "OWNER",
            STOCK: "STOCK",
            "BUSINESS OWNER": "OWNER",
            "STOCK MANAGER": "STOCK",
            CASHIER: "CASHIER",
            JIBU: "JIBU",
            WAITER: "WAITER",
            "AGENCY BANKING": "AGENCY BANKING",
            "MTN EXPRESS SHOP": "MTN EXPRESS SHOP",
            "AIRTEL MONEY SHOP": "AIRTEL MONEY SHOP",
            IT: "IT",
            "IT SYSTEM MANAGER": "IT"
        };
        appendUserRow(worker, roleCodes[worker.role] || worker.role, worker.phone, worker.image, false);
    });

    renderPendingUserApprovals();
    renderPasswordResetRequests();

}

async function resetUserPassword(username) {
    const result = await formDialog({
        title: `Reset password for ${username}`,
        message: "At least 8 characters with uppercase and lowercase letters, a number, and a symbol.",
        fields: [
            { name: "password", label: "New password", type: "password", autocomplete: "new-password" },
            { name: "confirmation", label: "Confirm new password", type: "password", autocomplete: "new-password" }
        ],
        confirmLabel: "Continue",
        validate: values => {
            if (!isStrongPassword(values.password))
                return "Password must be at least 8 characters and include uppercase and lowercase letters, a number, and a symbol.";
            if (values.password !== values.confirmation)
                return "The passwords do not match.";
            return null;
        }
    });
    if (!result)
        return;
    const password = result.password;

    const resetTwoFactor = await confirmDialog(
        "Turn it off only if they lost access to their phone, authenticator app, or email.",
        { title: `Also turn off two-step verification for ${username}?`, confirmLabel: "Turn it off", cancelLabel: "Keep it on" }
    );

    try {
        await window.backendRequest("users/reset-password", {
            method: "POST",
            body: { username, password, resetTwoFactor }
        });
        showToast(`Password for ${username} was reset${resetTwoFactor ? " and two-step verification was turned off" : ""}. They were notified by SMS/email when configured.`, "success");
        // A password reset also unlocks the account on the server.
        workers.forEach(worker => {
            if (String(worker.username).toLowerCase() === String(username).toLowerCase())
                delete worker.lockedUntil;
        });
        renderUsers();
    } catch (error) {
        showToast(error.message, "error");
    }
}

async function unlockUserAccount(account, button) {

    button.disabled = true;
    button.textContent = "Unlocking…";
    try {
        await window.backendRequest(`users/${encodeURIComponent(account.id)}/unlock`, { method: "POST", body: {} });
    } catch (error) {
        button.disabled = false;
        button.textContent = "Unlock";
        showToast(error.message, "error");
        return;
    }
    delete account.lockedUntil;
    showToast(`${account.name}'s account was unlocked. They can sign in now.`, "success");
    renderUsers();
}


async function renderPasswordResetRequests() {
    const table = document.getElementById("passwordResetRequestsTable");
    const box = document.getElementById("passwordResetRequestsBox");
    if (!table || !box)
        return;

    if (!currentUser || currentUser.role !== "IT") {
        box.classList.add("hidden");
        return;
    }

    box.classList.remove("hidden");
    let requests;
    try {
        const result = await window.backendRequest("users/password-reset-requests");
        requests = result.requests || [];
    } catch (error) {
        table.innerHTML = `<tr><td colspan="5">${safe(error.message || "Could not load password-reset requests.")}</td></tr>`;
        return;
    }

    if (!requests.length) {
        table.innerHTML = '<tr><td colspan="5">No password-reset requests are waiting for review.</td></tr>';
        return;
    }

    table.innerHTML = requests.map(request => `
        <tr>
            <td>${safe(request.name || "-")}</td>
            <td>${safe(request.username || "-")}</td>
            <td>${safe(getRoleName(normalizeRoleCode(request.role || "")) || "-")}</td>
            <td>${safe(request.requestedAt || "-")}</td>
            <td>
                <button type="button" class="action-button increase" data-reset-username="${safe(request.username)}">Reset Password</button>
                <button type="button" class="action-button remove" data-dismiss-request="${Number(request.id)}">Dismiss</button>
            </td>
        </tr>
    `).join("");

    table.querySelectorAll("[data-reset-username]").forEach(button => {
        button.addEventListener("click", () => resetUserPassword(button.dataset.resetUsername));
    });
    table.querySelectorAll("[data-dismiss-request]").forEach(button => {
        button.addEventListener("click", () => dismissPasswordResetRequest(Number(button.dataset.dismissRequest)));
    });
}

async function dismissPasswordResetRequest(requestId) {
    if (!currentUser || currentUser.role !== "IT")
        return;
    if (!(await confirmDialog("The request will be removed from the list. The password will not change.", { title: "Dismiss this password-reset request?", confirmLabel: "Dismiss request" })))
        return;

    try {
        await window.backendRequest(`users/password-reset-requests/${requestId}/dismiss`, {
            method: "POST",
            body: {}
        });
        renderPasswordResetRequests();
    } catch (error) {
        showToast(error.message, "error");
    }
}


async function renderPendingUserApprovals() {

    const table = document.getElementById("pendingUserApprovalsTable");
    const box = document.getElementById("pendingUserApprovalsBox");

    if (!table || !box)
        return;

    if (!currentUser || currentUser.role !== "IT") {
        box.classList.add("hidden");
        return;
    }

    box.classList.remove("hidden");

    try {
        const result = await window.backendRequest("users/registrations");
        pendingUserApprovals = result.requests || [];
    } catch (error) {
        table.innerHTML = `<tr><td colspan="6">${safe(error.message || "Could not load registration requests.")}</td></tr>`;
        return;
    }

    if (!pendingUserApprovals.length) {
        table.innerHTML = "<tr><td colspan=\"6\">No user registrations are waiting for IT approval.</td></tr>";
        return;
    }

    table.innerHTML = pendingUserApprovals.map(request => `
        <tr>
            <td>${safe(request.name || "-")}</td>
            <td>${safe(request.phone || "-")}</td>
            <td>${safe(request.requestedAt || "-")}</td>
            <td>
                <select id="pendingRegistrationRole-${Number(request.id)}" required>
                    <option value="">Select role</option>
                    ${registrationAssignableRoles.map(role =>
                        `<option value="${safe(role)}">${safe(getRoleName(role))}</option>`
                    ).join("")}
                </select>
            </td>
            <td><button type="button" class="action-button" onclick="openPendingRegistrationDetails(${jsArg(request.id)})">Review details</button></td>
            <td>
                <button type="button" class="action-button increase" onclick="approvePendingUserApproval(${Number(request.id)}, document.getElementById('pendingRegistrationRole-${Number(request.id)}').value)">Approve</button>
                <button type="button" class="action-button remove" onclick="rejectPendingUserApproval(${jsArg(request.id)})">Reject</button>
            </td>
        </tr>
    `).join("");

}

function openPendingRegistrationDetails(id) {
    if (!currentUser || currentUser.role !== "IT") {
        showToast("Only the IT System Manager can review pending registrations.", "error");
        return;
    }

    const request = pendingUserApprovals.find(item => item.id === id);
    const modal = document.getElementById("pendingRegistrationDetailModal");
    const content = document.getElementById("pendingRegistrationDetailContent");

    if (!request || !modal || !content)
        return;

    const addressParts = request.addressParts || {};
    const nationalIdLink = safePdfHref(request.nationalId)
        ? `<a href="#" data-pdf="${safe(request.nationalId)}">${safe(request.nationalIdName || "View PDF")}</a>`
        : "No PDF uploaded";

    content.innerHTML = `
        <div class="worker-detail-header">
            <img src="${safe(safeImageSrc(request.image))}" alt="${safe(request.name)} photo">
            <div>
                <h3>${safe(request.name)}</h3>
                <span class="role-label">Role assigned by IT during approval</span>
            </div>
        </div>
        <div class="worker-detail-grid">
            <p><b>Applicant phone:</b> ${safe(request.phone || "-")}</p>
            <p><b>Gender:</b> ${safe(request.gender || "-")}</p>
            <p><b>Father:</b> ${safe(request.fatherName || "-")} (${safe(request.fatherPhone || "-")})</p>
            <p><b>Mother:</b> ${safe(request.motherName || "-")} (${safe(request.motherPhone || "-")})</p>
            <p><b>Province:</b> ${safe(addressParts.province || "-")}</p>
            <p><b>District:</b> ${safe(addressParts.district || "-")}</p>
            <p><b>Sector:</b> ${safe(addressParts.sector || "-")}</p>
            <p><b>Cell:</b> ${safe(addressParts.cell || "-")}</p>
            <p><b>Village:</b> ${safe(addressParts.village || "-")}</p>
            <p><b>Username:</b> ${safe(request.username || "-")}</p>
            <p><b>ID file:</b> ${nationalIdLink}</p>
        </div>
    `;
    modal.classList.remove("hidden");
}

function closePendingRegistrationDetails() {
    const modal = document.getElementById("pendingRegistrationDetailModal");
    if (modal)
        modal.classList.add("hidden");
}


async function approvePendingUserApproval(id, role) {

    if (!currentUser || currentUser.role !== "IT") {
        showToast("Only the IT System Manager can approve new user registrations.", "error");
        return;
    }

    const request = pendingUserApprovals.find(item => item.id === id);
    if (!request)
        return;
    if (!registrationAssignableRoles.includes(role)) {
        showToast("Select a role before approving this account.", "error");
        return;
    }

    try {
        const result = await window.backendRequest(`users/registrations/${id}/approve`, {
            method: "POST",
            body: { role }
        });
        workers.push(result.user);
        saveAllData();
        renderUsers();
        showToast(`User ${request.name} has been approved and can now sign in.`, "success");
    } catch (error) {
        showToast(error.message, "error");
    }

}


async function rejectPendingUserApproval(id) {

    if (!currentUser || currentUser.role !== "IT") {
        showToast("Only the IT System Manager can manage pending registrations.", "error");
        return;
    }

    const request = pendingUserApprovals.find(item => item.id === id);

    if (!request)
        return;

    if (!(await confirmDialog(`${request.name} will not get an account.`, { title: "Reject this registration?", confirmLabel: "Reject", danger: true })))
        return;

    try {
        await window.backendRequest(`users/registrations/${id}/reject`, {
            method: "POST",
            body: {}
        });
        pendingUserApprovals = pendingUserApprovals.filter(item => item.id !== id);
        renderUsers();
        showToast(`Registration for ${request.name} was rejected.`, "success");
    } catch (error) {
        showToast(error.message || "The registration request could not be rejected.", "error");
    }

}


function renderLoginAudit() {

    const table = document.getElementById("loginAuditTable");
    const dateInput = document.getElementById("loginAuditDate");

    if (!table || !dateInput || !currentUser || currentUser.role !== "IT") {
        if (table)
            table.innerHTML = "";
        return;
    }

    if (!dateInput.value)
        dateInput.value = todayKey();

    const dayEvents = activityLog
        .filter(entry =>
            isAuthenticationEvent(entry) && entry.dateKey === dateInput.value
        )
        .slice()
        .reverse();

    table.innerHTML = dayEvents.length
        ? dayEvents.map(entry => `
            <tr>
                <td>${safe(entry.dateTime || "-")}</td>
                <td>${safe(entry.by || "-")}</td>
                <td>${safe(getRoleName(entry.role || "-"))}</td>
                <td>${safe(String(entry.type).replace(/_/g, " "))}</td>
                <td>${safe(entry.description || "-")}</td>
            </tr>
        `).join("")
        : `<tr><td colspan="5" class="activity-empty">No sign-in activity for this date.</td></tr>`;
}


/* =========================================================
   BUSINESS SETTINGS
========================================================= */

function loadBusinessSettings() {

    document
        .getElementById(
            "businessName"
        )
        .value =
        business.name;


    document
        .getElementById(
            "businessLocation"
        )
        .value =
        business.location;


    document
        .getElementById(
            "businessPhone"
        )
        .value =
        business.phone;

    const logoPreview = document.getElementById("businessLogoPreview");
    if (business.logo) {
        logoPreview.src = business.logo;
        logoPreview.classList.remove("hidden");
    } else {
        logoPreview.removeAttribute("src");
        logoPreview.classList.add("hidden");
    }

}


async function loadBusinessLogo(event) {

    if (!currentUser || currentUser.role !== "IT") {
        showToast("Only the IT System Manager can change the receipt logo.", "error");
        event.target.value = "";
        return;
    }

    const file =
        event.target.files[0];


    if (!file)
        return;


    if (!file.type.startsWith("image/") || file.size > 1024 * 1024) {
        showToast("Choose an image no larger than 1 MB.", "error");
        event.target.value = "";
        return;
    }

    try {
        business.logo = await readFileAsDataUrl(file);
        const logoPreview = document.getElementById("businessLogoPreview");
        logoPreview.src = business.logo;
        logoPreview.classList.remove("hidden");
    } catch (error) {
        showToast(error.message || "The logo image could not be read. Please try again.", "error");
        event.target.value = "";
    }

}


function saveBusinessSettings() {

    if (!currentUser || currentUser.role !== "IT") {
        showToast("Only the IT System Manager can edit business and receipt settings.", "error");
        return;
    }

    business.name =
        document
            .getElementById(
                "businessName"
            )
            .value.trim();


    business.location =
        document
            .getElementById(
                "businessLocation"
            )
            .value.trim();


    business.phone =
        document
            .getElementById(
                "businessPhone"
            )
            .value.trim();


    saveAllData();

    updateBusinessDisplay();


    showToast(
        "Business settings saved.", "success");

}


function updateBusinessDisplay() {

    document
        .getElementById(
            "receiptBarName"
        )
        .textContent =
        business.name;


    document
        .getElementById(
            "receiptBarLocation"
        )
        .textContent =
        business.location;


    document
        .getElementById(
            "receiptBarPhone"
        )
        .textContent =
        business.phone;

}


/* =========================================================
   DASHBOARD
========================================================= */

function renderJibuDashboardStock() {

    const section = document.getElementById("jibuDashboardStock");
    const grid = document.getElementById("jibuDashboardProducts");
    const itemCount = document.getElementById("jibuDashboardItemCount");

    if (!section || !grid || !itemCount)
        return;

    const isJibu = currentUser && currentUser.role === "JIBU";
    section.classList.toggle("hidden", !isJibu);

    if (!isJibu)
        return;

    const inventory = getCashierInventory();
    itemCount.textContent = `${inventory.length} product${inventory.length === 1 ? "" : "s"}`;
    grid.innerHTML = "";

    if (!inventory.length) {
        grid.innerHTML = `<p class="jibu-dashboard-empty">No products in your stock yet.</p>`;
        return;
    }

    inventory.forEach(product => {
        const card = document.createElement("article");
        card.className = "jibu-dashboard-product";
        card.setAttribute("role", "button");
        card.setAttribute("tabindex", "0");
        card.setAttribute("aria-label", `View details for ${product.name}`);
        card.addEventListener("click", () => showJibuDashboardProductDetails(product.id));
        card.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                showJibuDashboardProductDetails(product.id);
            }
        });

        if (product.image) {
            const image = document.createElement("img");
            image.src = product.image;
            image.alt = `${product.name} product`;
            image.loading = "lazy";
            card.appendChild(image);
        } else {
            const placeholder = document.createElement("div");
            placeholder.className = "jibu-dashboard-image-placeholder";
            placeholder.textContent = "No image";
            card.appendChild(placeholder);
        }

        const details = document.createElement("div");
        details.className = "jibu-dashboard-product-details";

        const name = document.createElement("h3");
        name.textContent = product.name;

        const quantity = document.createElement("p");
        quantity.className = "jibu-dashboard-quantity";
        quantity.textContent = String(Number(product.quantity) || 0);

        const label = document.createElement("span");
        label.textContent = "in stock";

        details.append(name, quantity, label);
        card.appendChild(details);
        grid.appendChild(card);
    });
}


function getJibuStartupMaterialList(username) {

    if (!username)
        return [];

    if (!Array.isArray(jibuStartupMaterials[username]))
        jibuStartupMaterials[username] = [];

    return jibuStartupMaterials[username];
}


function isStartupMaterialsAccount(worker) {

    return worker && ["JIBU", "CASHIER"].includes(worker.role);
}


function loadStartupMaterialsManager() {

    if (!currentUser || currentUser.role !== "STOCK")
        return;

    const select = document.getElementById("startupMaterialJibuSelect");
    if (!select)
        return;

    const selectedUsername = select.value;
    const businessUsers = workers.filter(isStartupMaterialsAccount);

    select.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = businessUsers.length ? "Select JIBU or Cashier account" : "No JIBU or Cashier accounts found";
    select.appendChild(placeholder);

    businessUsers.forEach(worker => {
        const option = document.createElement("option");
        option.value = worker.username;
        option.textContent = `${worker.name} - ${worker.role} (${worker.username})`;
        select.appendChild(option);
    });

    select.value = businessUsers.some(worker => worker.username === selectedUsername)
        ? selectedUsername
        : (businessUsers[0]?.username || "");

    renderStartupMaterialsManager();
}


function renderStartupMaterialsManager() {

    const table = document.getElementById("startupMaterialsManagerTable");
    const select = document.getElementById("startupMaterialJibuSelect");

    if (!table || !select || !currentUser || currentUser.role !== "STOCK")
        return;

    const username = select.value;
    const owner = workers.find(worker => isStartupMaterialsAccount(worker) && worker.username === username);

    if (!owner) {
        table.innerHTML = `<tr><td colspan="5">Select a JIBU or Cashier account to manage its startup materials.</td></tr>`;
        return;
    }

    const materials = getJibuStartupMaterialList(username);

    if (!materials.length) {
        table.innerHTML = `<tr><td colspan="5">No startup materials registered for ${safe(owner.name)}.</td></tr>`;
        return;
    }

    table.innerHTML = "";
    materials.forEach(material => {
        const row = document.createElement("tr");
        const nameCell = document.createElement("td");
        nameCell.innerHTML = `
            <div class="startup-material-name">
                ${material.image
                ? `<img class="startup-material-thumbnail" src="${safe(material.image)}" alt="">`
                : `<span class="startup-material-thumbnail-placeholder">No image</span>`}
                <span>${safe(material.name)}</span>
            </div>
        `;

        const quantityCell = document.createElement("td");
        quantityCell.textContent = String(material.quantity);

        const changeCell = document.createElement("td");
        const changeInput = document.createElement("input");
        changeInput.type = "number";
        changeInput.step = "1";
        changeInput.placeholder = "+ received / - damaged";
        changeInput.setAttribute("aria-label", `Quantity change for ${material.name}`);
        changeCell.appendChild(changeInput);

        const reasonCell = document.createElement("td");
        const reasonSelect = document.createElement("select");
        reasonSelect.setAttribute("aria-label", `Reason for changing ${material.name}`);
        [
            ["RECEIVED", "Received / replenished"],
            ["DAMAGED", "Damaged"],
            ["SOLD_USED", "Sold / used"],
            ["CORRECTION", "Count correction"]
        ].forEach(([value, label]) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = label;
            reasonSelect.appendChild(option);
        });
        reasonCell.appendChild(reasonSelect);

        const actionCell = document.createElement("td");
        const applyButton = document.createElement("button");
        applyButton.type = "button";
        applyButton.className = "action-button increase";
        applyButton.textContent = "Apply";
        applyButton.addEventListener("click", () => {
            applyStartupMaterialAdjustment(
                username,
                material.id,
                Number(changeInput.value),
                reasonSelect.value
            );
        });
        actionCell.appendChild(applyButton);

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.className = "action-button edit";
        editButton.textContent = "Edit";
        editButton.addEventListener("click", () => openStartupMaterialEdit(username, material.id));
        actionCell.appendChild(editButton);

        const removeButton = document.createElement("button");
        removeButton.type = "button";
        removeButton.className = "action-button remove";
        removeButton.textContent = "Remove";
        removeButton.addEventListener("click", () => removeStartupMaterial(username, material.id));
        actionCell.appendChild(removeButton);

        row.append(nameCell, quantityCell, changeCell, reasonCell, actionCell);
        table.appendChild(row);
    });
}


async function removeStartupMaterial(username, materialId) {

    if (!currentUser || currentUser.role !== "STOCK") {
        showToast("Only the Stock Manager can remove startup materials.", "error");
        return;
    }

    const owner = workers.find(worker => isStartupMaterialsAccount(worker) && worker.username === username);
    const materials = getJibuStartupMaterialList(username);
    const materialIndex = materials.findIndex(item => item.id === materialId);
    const material = materials[materialIndex];

    if (!owner || !material)
        return;

    if (!(await confirmDialog(`${material.name} will be removed from ${owner.name}'s startup materials. This cannot be undone.`, { title: "Remove startup material?", confirmLabel: "Remove", danger: true })))
        return;

    materials.splice(materialIndex, 1);
    logActivity("STARTUP_MATERIAL_REMOVED", `${currentUser.name} removed ${material.name} from ${owner.name}'s startup materials.`);
    saveAllData();
    renderStartupMaterialsManager();
}


function openStartupMaterialEdit(username, materialId) {

    if (!currentUser || currentUser.role !== "STOCK")
        return;

    const material = getJibuStartupMaterialList(username).find(item => item.id === materialId);
    if (!material)
        return;

    editingStartupMaterial = { username, materialId };
    document.getElementById("startupMaterialEditName").value = material.name;

    const preview = document.getElementById("startupMaterialEditPreview");
    if (material.image) {
        preview.src = material.image;
        preview.classList.remove("hidden");
    } else {
        preview.removeAttribute("src");
        preview.classList.add("hidden");
    }

    document.getElementById("startupMaterialEditModal").classList.remove("hidden");
}


function closeStartupMaterialEdit() {

    document.getElementById("startupMaterialEditModal").classList.add("hidden");
    document.getElementById("startupMaterialEditForm").reset();
    document.getElementById("startupMaterialEditPreview").classList.add("hidden");
    editingStartupMaterial = null;
}


document.getElementById("startupMaterialEditImage").addEventListener("change", function () {
    const file = this.files[0];
    const preview = document.getElementById("startupMaterialEditPreview");

    if (!file)
        return;

    if (!file.type.startsWith("image/") || file.size > 1024 * 1024) {
        showToast("Choose an image no larger than 1 MB.", "error");
        this.value = "";
        return;
    }

    preview.src = URL.createObjectURL(file);
    preview.classList.remove("hidden");
});


document.getElementById("startupMaterialEditForm").addEventListener("submit", function (event) {
    event.preventDefault();

    if (!currentUser || currentUser.role !== "STOCK" || !editingStartupMaterial) {
        showToast("Only the Stock Manager can edit startup materials.", "error");
        return;
    }

    const { username, materialId } = editingStartupMaterial;
    const owner = workers.find(worker => isStartupMaterialsAccount(worker) && worker.username === username);
    const material = getJibuStartupMaterialList(username).find(item => item.id === materialId);
    const name = document.getElementById("startupMaterialEditName").value.trim();
    const file = document.getElementById("startupMaterialEditImage").files[0];

    if (!owner || !material || !name) {
        showToast("Enter a material name.", "error");
        return;
    }

    if (getJibuStartupMaterialList(username).some(item =>
        item.id !== materialId && item.name.toLowerCase() === name.toLowerCase()
    )) {
        showToast("Another material with this name already exists for this JIBU account.", "error");
        return;
    }

    const saveEdit = image => {
        const oldName = material.name;
        material.name = name;
        if (image)
            material.image = image;
        material.updatedAt = new Date().toLocaleString();
        material.lastReason = "Material details edited";
        material.history = material.history || [];
        material.history.push({
            delta: 0,
            reason: "Material details edited",
            by: currentUser.name,
            dateTime: material.updatedAt
        });

        logActivity("STARTUP_MATERIAL_EDITED", `${currentUser.name} edited ${oldName} for ${owner.name}.`);
        saveAllData();
        closeStartupMaterialEdit();
        renderStartupMaterialsManager();
    };

    if (!file) {
        saveEdit("");
        return;
    }

    if (!file.type.startsWith("image/") || file.size > 1024 * 1024) {
        showToast("Choose an image no larger than 1 MB.", "error");
        return;
    }

    const reader = new FileReader();
    reader.onload = () => saveEdit(reader.result);
    reader.readAsDataURL(file);
});


document.getElementById("startupMaterialImage").addEventListener("change", function () {
    const file = this.files[0];
    const preview = document.getElementById("startupMaterialImagePreview");

    if (!file) {
        preview.removeAttribute("src");
        preview.classList.add("hidden");
        return;
    }

    if (!file.type.startsWith("image/") || file.size > 1024 * 1024) {
        showToast("Choose an image no larger than 1 MB.", "error");
        this.value = "";
        preview.removeAttribute("src");
        preview.classList.add("hidden");
        return;
    }

    preview.src = URL.createObjectURL(file);
    preview.classList.remove("hidden");
});


document
    .getElementById("startupMaterialForm")
    .addEventListener("submit", function (event) {

        event.preventDefault();

        if (!currentUser || currentUser.role !== "STOCK") {
            showToast("Only the Stock Manager can add or change startup materials.", "error");
            return;
        }

        const username = document.getElementById("startupMaterialJibuSelect").value;
        const owner = workers.find(worker => isStartupMaterialsAccount(worker) && worker.username === username);
        const name = document.getElementById("startupMaterialName").value.trim();
        const quantity = Number(document.getElementById("startupMaterialQuantity").value);
        const file = document.getElementById("startupMaterialImage").files[0];

        if (!owner) {
            showToast("Select a JIBU or Cashier account first.", "error");
            return;
        }

        if (!name || !Number.isInteger(quantity) || quantity < 0) {
            showToast("Enter a material name and a whole-number starting quantity of zero or more.", "error");
            return;
        }

        if (file && (!file.type.startsWith("image/") || file.size > 1024 * 1024)) {
            showToast("Choose an image no larger than 1 MB.", "error");
            return;
        }

        const materials = getJibuStartupMaterialList(username);
        if (materials.some(material => material.name.toLowerCase() === name.toLowerCase())) {
            showToast("This startup material already exists for the selected JIBU account.", "error");
            return;
        }

        const form = this;
        const addMaterial = image => {
            materials.push({
                id: Date.now() + Math.random(),
                name,
                image,
                quantity,
                updatedAt: new Date().toLocaleString(),
                lastReason: "Opening inventory",
                history: [{
                    delta: quantity,
                    reason: "Opening inventory",
                    by: currentUser.name,
                    dateTime: new Date().toLocaleString()
                }]
            });

            logActivity("STARTUP_MATERIAL_ADDED", `${currentUser.name} added ${name} for ${owner.name} with quantity ${quantity}.`);
            saveAllData();
            form.reset();
            document.getElementById("startupMaterialImagePreview").classList.add("hidden");
            renderStartupMaterialsManager();
        };

        if (!file) {
            addMaterial("");
            return;
        }

        const reader = new FileReader();
        reader.onload = () => addMaterial(reader.result);
        reader.readAsDataURL(file);
    });


function applyStartupMaterialAdjustment(username, materialId, delta, reason) {

    if (!currentUser || currentUser.role !== "STOCK") {
        showToast("Only the Stock Manager can change startup material quantities.", "error");
        return;
    }

    const owner = workers.find(worker => isStartupMaterialsAccount(worker) && worker.username === username);
    const material = getJibuStartupMaterialList(username).find(item => item.id === materialId);

    if (!owner || !material)
        return;

    if (!Number.isInteger(delta) || delta === 0) {
        showToast("Enter a non-zero whole-number quantity change.", "error");
        return;
    }

    if ((reason === "RECEIVED" && delta < 0) || (["DAMAGED", "SOLD_USED"].includes(reason) && delta > 0)) {
        showToast("The quantity change direction does not match the selected reason.", "error");
        return;
    }

    if (material.quantity + delta < 0) {
        showToast(`This change would make stock negative. Current quantity: ${material.quantity}.`, "error");
        return;
    }

    const reasonLabels = {
        RECEIVED: "Received / replenished",
        DAMAGED: "Damaged",
        SOLD_USED: "Sold / used",
        CORRECTION: "Count correction"
    };
    const reasonLabel = reasonLabels[reason] || "Count correction";
    material.quantity += delta;
    material.updatedAt = new Date().toLocaleString();
    material.lastReason = reasonLabel;
    material.history = material.history || [];
    material.history.push({
        delta,
        reason: reasonLabel,
        by: currentUser.name,
        dateTime: material.updatedAt
    });

    logActivity("STARTUP_MATERIAL_ADJUSTED", `${currentUser.name} changed ${material.name} for ${owner.name} by ${delta} (${reasonLabel}).`);
    saveAllData();
    renderStartupMaterialsManager();
}


function renderStartupMaterialsForUser(role, tableId) {

    const table = document.getElementById(tableId);
    if (!table || !currentUser || currentUser.role !== role)
        return;

    const materials = getJibuStartupMaterialList(currentUser.username);
    table.innerHTML = materials.length
        ? materials.map(material => `
            <tr>
                <td>
                    <div class="startup-material-name">
                        ${material.image
                ? `<img class="startup-material-thumbnail" src="${safe(material.image)}" alt="">`
                : `<span class="startup-material-thumbnail-placeholder">No image</span>`}
                        <span>${safe(material.name)}</span>
                    </div>
                </td>
                <td><strong>${Number(material.quantity) || 0}</strong></td>
                <td class="${material.quantity > 0 ? "available" : "out-stock"}">${material.quantity > 0 ? "IN STOCK" : "OUT OF STOCK"}</td>
                <td>${safe(material.updatedAt || "-")}${material.lastReason ? `<br><small>${safe(material.lastReason)}</small>` : ""}</td>
            </tr>
        `).join("")
        : `<tr><td colspan="4">No startup materials have been assigned to your business.</td></tr>`;
}


function renderJibuStartupMaterials() {

    renderStartupMaterialsForUser("JIBU", "jibuStartupMaterialsTable");
}


function renderCashierStartupMaterials() {

    renderStartupMaterialsForUser("CASHIER", "cashierStartupMaterialsTable");
}


function showJibuDashboardProductDetails(productId) {

    if (!currentUser || currentUser.role !== "JIBU")
        return;

    const product = getCashierInventory().find(item => item.id === productId);
    const modal = document.getElementById("jibuDashboardProductModal");
    const details = document.getElementById("jibuDashboardProductDetails");

    if (!product || !modal || !details)
        return;

    const productRequests = stockRequests
        .filter(request =>
            request.productId === productId &&
            (request.requestedByUsername
                ? request.requestedByUsername === currentUser.username
                : request.requestedBy === currentUser.name)
        )
        .slice()
        .reverse();
    const latestRequest = productRequests[0];
    const status = latestRequest ? latestRequest.status : "No request";
    const statusClass = status === "APPROVED"
        ? "approved"
        : status === "REJECTED"
            ? "rejected"
            : status === "PENDING"
                ? "pending"
                : "";

    details.innerHTML = `
        ${product.image
            ? `<img class="jibu-product-detail-image" src="${safe(product.image)}" alt="${safe(product.name)}">`
            : `<div class="jibu-product-detail-placeholder">No product image</div>`}
        <dl class="jibu-product-detail-list">
            <div><dt>Product</dt><dd>${safe(product.name)}</dd></div>
            <div><dt>Category</dt><dd>${safe(product.category || "-")}</dd></div>
            <div><dt>${product.priceSet === false ? "Proposed unit price" : "Unit price"}</dt><dd>${product.priceSet === false ? money(product.proposedPrice || 0) : money(product.price || 0)}</dd></div>
            <div><dt>Available quantity</dt><dd>${Number(product.quantity) || 0}</dd></div>
            <div><dt>Stock status</dt><dd>${Number(product.quantity) > 0 ? "In stock" : "Out of stock"}</dd></div>
            <div><dt>Latest request</dt><dd><span class="status ${statusClass}">${safe(status)}</span></dd></div>
            ${latestRequest ? `
                <div><dt>Quantity requested</dt><dd>${Number(latestRequest.quantity) || 0}</dd></div>
                <div><dt>Requested at</dt><dd>${safe(latestRequest.dateTime || "-")}</dd></div>
                <div><dt>Reviewed by</dt><dd>${safe(latestRequest.approvedBy || "-")}</dd></div>
                <div><dt>Reviewed at</dt><dd>${safe(latestRequest.approvedDateTime || "-")}</dd></div>
            ` : ""}
        </dl>
    `;

    modal.classList.remove("hidden");
}


function closeJibuDashboardProductDetails() {

    document
        .getElementById("jibuDashboardProductModal")
        .classList.add("hidden");
}

function getStockManagerApprovedToday() {

    if (!currentUser || currentUser.role !== "STOCK")
        return [];

    const today = todayKey();
    const todayLabel = new Date().toLocaleDateString();

    return stockRequests.filter(request =>
        request.status === "APPROVED" &&
        (request.approvedByUsername
            ? request.approvedByUsername === currentUser.username
            : request.approvedBy === currentUser.name) &&
        (request.approvedDateKey === today ||
            (!request.approvedDateKey && (request.approvedDateTime || "").includes(todayLabel)))
    );
}


function showStockDashboardDetails(type) {

    if (!currentUser || currentUser.role !== "STOCK")
        return;

    const modal = document.getElementById("stockDashboardDetailModal");
    const title = document.getElementById("stockDashboardDetailTitle");
    const body = document.getElementById("stockDashboardDetailBody");

    if (!modal || !title || !body)
        return;

    let columns;
    let rows;
    let emptyMessage;

    if (type === "added") {
        title.textContent = "Products Added Today";
        columns = ["Time", "Product activity"];
        rows = activityLog
            .filter(entry =>
                entry.type === "PRODUCT_ADDED" &&
                entry.by === currentUser.name &&
                entry.dateKey === todayKey()
            )
            .slice()
            .reverse()
            .map(entry => [entry.dateTime || "-", entry.description || "Product added"]);
        emptyMessage = "No products added by you today.";
    } else if (type === "pending") {
        title.textContent = "Pending Stock Requests";
        columns = ["Requested", "Cashier", "Product", "Quantity", "Total"];
        rows = stockRequests
            .filter(request => request.status === "PENDING")
            .slice()
            .reverse()
            .map(request => [
                request.dateTime || "-",
                request.requestedBy || "-",
                request.productName || "-",
                Number(request.quantity) || 0,
                money(request.totalAmount || 0)
            ]);
        emptyMessage = "There are no pending stock requests.";
    } else if (type === "approved") {
        title.textContent = "Requests Approved by Me Today";
        columns = ["Approved", "Cashier", "Product", "Quantity", "Total"];
        rows = getStockManagerApprovedToday()
            .slice()
            .reverse()
            .map(request => [
                request.approvedDateTime || "-",
                request.requestedBy || "-",
                request.productName || "-",
                Number(request.quantity) || 0,
                money(request.totalAmount || 0)
            ]);
        emptyMessage = "You have not approved any requests today.";
    } else {
        return;
    }

    body.innerHTML = "";
    if (!rows.length) {
        const empty = document.createElement("p");
        empty.className = "stock-dashboard-detail-empty";
        empty.textContent = emptyMessage;
        body.appendChild(empty);
    } else {
        const table = document.createElement("table");
        const thead = document.createElement("thead");
        const headerRow = document.createElement("tr");
        columns.forEach(label => {
            const th = document.createElement("th");
            th.textContent = label;
            headerRow.appendChild(th);
        });
        thead.appendChild(headerRow);
        table.appendChild(thead);

        const tbody = document.createElement("tbody");
        rows.forEach(values => {
            const row = document.createElement("tr");
            values.forEach(value => {
                const cell = document.createElement("td");
                cell.textContent = String(value);
                row.appendChild(cell);
            });
            tbody.appendChild(row);
        });
        table.appendChild(tbody);
        body.appendChild(table);
    }

    modal.classList.remove("hidden");
}


function closeStockDashboardDetails() {

    document.getElementById("stockDashboardDetailModal")?.classList.add("hidden");
}


function getCapitalEligibleAccounts() {
    if (!currentUser)
        return [];

    return workers.filter(worker =>
        worker.username &&
        worker.username !== currentUser.username &&
        ["CASHIER", "STOCK", "JIBU", ...managedBusinessAccountRoles].includes(worker.role)
    );
}


function loadOwnerCapitalPage() {

    if (!currentUser || currentUser.role !== "OWNER")
        return;

    const select = document.getElementById("capitalAccountSelect");
    if (!select)
        return;

    const selectedUsername = select.value;
    const accounts = getCapitalEligibleAccounts();
    select.innerHTML = `<option value="">Select account</option>`;

    accounts.forEach(account => {
        const option = document.createElement("option");
        option.value = account.username;
        option.textContent = `${account.name} - ${account.role}`;
        select.appendChild(option);
    });

    select.value = accounts.some(account => account.username === selectedUsername)
        ? selectedUsername
        : "";
    select.onchange = () => {
        renderOwnerStartupProducts(businessCapitalAllocations[select.value]?.products || []);
    };

    renderOwnerStartupProducts(businessCapitalAllocations[select.value]?.products || []);
    renderOwnerCapitalTable();
    renderOwnerCapitalEvaluations();
}


function renderOwnerStartupProducts(productsToLoad) {

    const container = document.getElementById("ownerStartupProducts");
    if (!container)
        return;

    container.innerHTML = "";
    (productsToLoad || []).forEach(product => addOwnerStartupProduct(product));
    if (!container.querySelectorAll(".owner-startup-product-line").length)
        addOwnerStartupProduct();

    updateOwnerStartupCapitalTotal();
}


function addOwnerStartupProduct(product = {}) {

    const container = document.getElementById("ownerStartupProducts");
    if (!container)
        return;

    const row = document.createElement("div");
    row.className = "startup-capital-product-line owner-startup-product-line";

    const makeField = (labelText, className, inputType, value, placeholder) => {
        const field = document.createElement("div");
        field.className = "startup-capital-field";
        const label = document.createElement("label");
        label.textContent = labelText;
        const input = document.createElement("input");
        input.className = className;
        input.type = inputType;
        input.value = value ?? "";
        input.placeholder = placeholder;
        if (inputType === "number") {
            input.min = "0";
            input.step = className === "owner-capital-quantity" ? "1" : "any";
        }
        input.addEventListener("input", updateOwnerStartupCapitalTotal);
        field.append(label, input);
        return field;
    };

    const nameField = makeField("Product name", "owner-capital-product-name", "text", product.name, "Product name");
    const quantityField = makeField("Assigned quantity", "owner-capital-quantity", "number", product.quantity, "0");
    const unitValueField = makeField("Value per item (RWF)", "owner-capital-unit-value", "number", product.unitValue, "0");

    const lineTotalField = document.createElement("div");
    lineTotalField.className = "startup-capital-line-total";
    const lineTotalLabel = document.createElement("span");
    lineTotalLabel.textContent = "Assigned value";
    const lineTotal = document.createElement("strong");
    lineTotal.className = "owner-capital-line-total-value";
    lineTotal.textContent = money((Number(product.quantity) || 0) * (Number(product.unitValue) || 0));
    lineTotalField.append(lineTotalLabel, lineTotal);

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-request-item";
    removeButton.textContent = "Remove";
    removeButton.addEventListener("click", () => {
        row.remove();
        if (!container.querySelectorAll(".owner-startup-product-line").length)
            addOwnerStartupProduct();
        updateOwnerStartupCapitalTotal();
    });

    row.append(nameField, quantityField, unitValueField, lineTotalField, removeButton);
    container.appendChild(row);
    updateOwnerStartupCapitalTotal();
}


function updateOwnerStartupCapitalTotal() {

    const container = document.getElementById("ownerStartupProducts");
    const totalElement = document.getElementById("ownerStartupCapitalTotal");
    if (!container || !totalElement)
        return;

    let total = 0;
    container.querySelectorAll(".owner-startup-product-line").forEach(row => {
        const quantity = Number(row.querySelector(".owner-capital-quantity").value) || 0;
        const unitValue = Number(row.querySelector(".owner-capital-unit-value").value) || 0;
        const lineValue = quantity * unitValue;
        total += lineValue;
        row.querySelector(".owner-capital-line-total-value").textContent = money(lineValue);
    });

    totalElement.textContent = money(total);
}


function renderOwnerCapitalTable() {

    const table = document.getElementById("ownerCapitalTable");
    if (!table || !currentUser || currentUser.role !== "OWNER")
        return;

    const accounts = getCapitalEligibleAccounts();
    table.innerHTML = accounts.length
        ? accounts.map(account => {
            const assignment = businessCapitalAllocations[account.username];
            const actionCell = `
                <td>
                    <button type="button" class="action-button edit owner-capital-edit" data-username="${safe(account.username || "")}">
                        Edit
                    </button>
                </td>
            `;
            return `
                <tr>
                    <td>${safe(account.name)}</td>
                    <td>${safe(account.role)}</td>
                    <td>${assignment?.products?.length ? assignment.products.map(product => safe(product.name)).join(", ") : "No products assigned"}</td>
                    <td>${assignment ? money(assignment.amount) : "Not assigned"}</td>
                    <td>${safe(assignment?.updatedAt || "-")}</td>
                    ${actionCell}
                </tr>
            `;
        }).join("")
        : `<tr><td colspan="6">Create a Cashier, Stock Manager, JIBU, Agency Banking, MTN Express Shop, or Airtel Money Shop account before assigning startup capital.</td></tr>`;

    table.querySelectorAll(".owner-capital-edit").forEach(button => {
        button.addEventListener("click", () => {
            const select = document.getElementById("capitalAccountSelect");
            if (!select)
                return;

            select.value = button.dataset.username || "";
            renderOwnerStartupProducts(businessCapitalAllocations[select.value]?.products || []);
            window.scrollTo({ top: 0, behavior: "smooth" });
        });
    });
}


function closeOwnerCapitalEvaluationDetails() {

    document.getElementById("ownerCapitalEvaluationModal")?.classList.add("hidden");
}


function getSubmittedCapitalSnapshot(evaluation) {

    return evaluation.submissionSnapshot ||
        (evaluation.status === "SUBMITTED" ? evaluation : null);
}


function renderOwnerCapitalEvaluations() {

    const table = document.getElementById("ownerCapitalEvaluationsTable");
    if (!table || !currentUser || currentUser.role !== "OWNER")
        return;

    const submissions = Object.entries(startupCapitalEvaluations)
        .map(([username, evaluation]) => ({ username, snapshot: getSubmittedCapitalSnapshot(evaluation) }))
        .filter(entry => entry.snapshot)
        .sort((left, right) => (right.snapshot.submittedAt || "").localeCompare(left.snapshot.submittedAt || ""));

    table.innerHTML = submissions.length
        ? submissions.map(({ username, snapshot }) => {
            const account = workers.find(worker => worker.username === username);
            const difference = Number(snapshot.difference) || 0;
            const result = snapshot.result || (Math.abs(difference) < .005
                ? "BALANCED"
                : difference < 0 ? "LOSS" : "HIGH_CAPITAL");
            const resultClass = result === "BALANCED"
                ? "balanced"
                : result === "LOSS" ? "shortfall" : "surplus";

            return `
                <tr>
                    <td>${safe(account?.name || "Deleted account")}</td>
                    <td>${safe(account?.role || "-")}</td>
                    <td>${money(snapshot.assignedCapital || 0)}</td>
                    <td>${money(snapshot.totalValue || 0)}</td>
                    <td>${difference < 0 ? "-" : difference > 0 ? "+" : ""}${money(Math.abs(difference))}</td>
                    <td><span class="capital-status ${resultClass}">${safe(result.replace(/_/g, " "))}</span></td>
                    <td>${safe(snapshot.submittedAt || "-")}</td>
                    <td><button type="button" class="action-button edit capital-evaluation-view" data-username="${safe(username)}">View</button></td>
                </tr>
            `;
        }).join("")
        : `<tr><td colspan="8">No self-evaluations have been submitted.</td></tr>`;

    table.querySelectorAll(".capital-evaluation-view").forEach(button => {
        button.addEventListener("click", () => showOwnerCapitalEvaluation(button.dataset.username));
    });
}


function showOwnerCapitalEvaluation(username) {

    if (!currentUser || currentUser.role !== "OWNER")
        return;

    const evaluation = startupCapitalEvaluations[username];
    const snapshot = evaluation && getSubmittedCapitalSnapshot(evaluation);
    const account = workers.find(worker => worker.username === username);
    const modal = document.getElementById("ownerCapitalEvaluationModal");
    const title = document.getElementById("ownerCapitalEvaluationTitle");
    const details = document.getElementById("ownerCapitalEvaluationDetails");

    if (!snapshot || !modal || !title || !details)
        return;

    title.textContent = `Business Evaluation: ${account?.name || "Deleted Account"}`;
    const assignedProducts = snapshot.assignedProducts || businessCapitalAllocations[username]?.products || [];
    const evaluatedProducts = snapshot.products || [];
    const difference = Number(snapshot.difference) || 0;

    details.innerHTML = `
        <p><strong>Role:</strong> ${safe(account?.role || "-")}</p>
        <p><strong>Submitted:</strong> ${safe(snapshot.submittedAt || "-")}</p>
        <p><strong>Assigned startup capital:</strong> ${money(snapshot.assignedCapital || 0)}</p>
        <p><strong>Cash counted:</strong> ${money(snapshot.cashAmount || 0)}</p>
        <p><strong>Mobile money available:</strong> ${money(snapshot.mobileMoneyAvailable || 0)}</p>
        <p><strong>Unpaid loans:</strong> ${money(snapshot.unpaidLoans || 0)}</p>
        <p><strong>Deposit money:</strong> ${money(snapshot.depositMoney || 0)}</p>
        <p><strong>Product value counted:</strong> ${money(evaluatedProducts.reduce((sum, item) => sum + (Number(item.totalValue) || 0), 0))}</p>
        <p><strong>Total counted:</strong> ${money(snapshot.totalValue || 0)}</p>
        <p><strong>Difference:</strong> ${difference < 0 ? "-" : difference > 0 ? "+" : ""}${money(Math.abs(difference))}</p>
        <p><strong>Result:</strong> ${safe(String(snapshot.result || "").replace(/_/g, " "))}</p>
        <h3>Products assigned at startup</h3>
        <div class="capital-detail-lines">${assignedProducts.length
            ? assignedProducts.map(item => `<p>${safe(item.name)} — ${Number(item.quantity) || 0} × ${money(item.unitValue)} = ${money(item.totalValue)}</p>`).join("")
            : "<p>No assigned product details available.</p>"}</div>
        <h3>Products counted in evaluation</h3>
        <div class="capital-detail-lines">${evaluatedProducts.length
            ? evaluatedProducts.map(item => `<p>${safe(item.name)} — ${Number(item.quantity) || 0} × ${money(item.unitValue)} = ${money(item.totalValue)}</p>`).join("")
            : "<p>No products entered.</p>"}</div>
    `;

    modal.classList.remove("hidden");
}


function closeOwnerCapitalEvaluationDetails() {

    document.getElementById("ownerCapitalEvaluationModal")?.classList.add("hidden");
}


const businessCapitalForm = document.getElementById("businessCapitalForm");
if (businessCapitalForm)
    businessCapitalForm.addEventListener("submit", function (event) {
        event.preventDefault();

        if (!currentUser || currentUser.role !== "OWNER") {
            showToast("Only the Business Owner can assign startup capital.", "error");
            return;
        }

        const username = document.getElementById("capitalAccountSelect").value;
        const account = getCapitalEligibleAccounts().find(worker => worker.username === username);
        if (!account) {
            showToast("Select an eligible business account before assigning startup capital.", "error");
            return;
        }

        const assignedProducts = [];
        for (const row of document.querySelectorAll("#ownerStartupProducts .owner-startup-product-line")) {
            const name = row.querySelector(".owner-capital-product-name").value.trim();
            const quantityValue = row.querySelector(".owner-capital-quantity").value;
            const unitValueValue = row.querySelector(".owner-capital-unit-value").value;

            if (!name && !quantityValue && !unitValueValue)
                continue;

            const quantity = Number(quantityValue);
            const unitValue = Number(unitValueValue);
            if (!name || !Number.isInteger(quantity) || quantity <= 0 || !Number.isFinite(unitValue) || unitValue <= 0) {
                showToast("For each assigned product, enter a name, a whole-number quantity greater than zero, and a value per item greater than zero.", "error");
                return;
            }

            assignedProducts.push({ name, quantity, unitValue, totalValue: quantity * unitValue });
        }

        if (!assignedProducts.length) {
            showToast("Add at least one startup product before assigning capital.", "error");
            return;
        }

        const amount = assignedProducts.reduce((sum, product) => sum + product.totalValue, 0);

        businessCapitalAllocations[username] = {
            amount,
            products: assignedProducts,
            setBy: currentUser.name,
            updatedAt: new Date().toLocaleString()
        };

        logActivity("STARTUP_CAPITAL_ASSIGNED", `${currentUser.name} assigned startup products worth ${money(amount)} to ${account.name} (${account.role}).`);
        saveAllData();
        renderOwnerCapitalTable();
        showToast(`Startup capital for ${account.name} is now ${money(amount)}, calculated from the assigned products.`, "success");
    });


function getAvailableStartupCapitalProducts() {

    if (!currentUser)
        return [];

    const inventory = currentUser.role === "STOCK"
        ? products
        : getCashierInventory();

    return inventory.filter(product =>
        Number(product.quantity) > 0 &&
        product.priceSet !== false &&
        Number.isFinite(Number(product.price)) &&
        Number(product.price) > 0
    );
}


function loadStartupCapitalEvaluation() {

    if (!currentUser || !["CASHIER", "STOCK", "JIBU", ...managedBusinessAccountRoles].includes(currentUser.role))
        return;

    const saved = startupCapitalEvaluations[currentUser.username] || { cashAmount: 0, mobileMoneyAvailable: 0, unpaidLoans: 0, depositMoney: 0, products: [] };
    document.getElementById("startupCapitalCash").value = saved.cashAmount ?? 0;
    document.getElementById("startupCapitalMobileMoney").value = saved.mobileMoneyAvailable ?? 0;
    document.getElementById("startupCapitalUnpaidLoans").value = saved.unpaidLoans ?? 0;
    document.getElementById("startupCapitalDepositMoney").value = saved.depositMoney ?? 0;

    const container = document.getElementById("startupCapitalProducts");
    container.innerHTML = "";
    const availableProducts = getAvailableStartupCapitalProducts();
    (saved.products || []).forEach(savedProduct => {
        const inventoryProduct = availableProducts.find(product =>
            product.id === savedProduct.productId ||
            (!savedProduct.productId && product.name.toLowerCase() === String(savedProduct.name || "").toLowerCase())
        );
        if (inventoryProduct)
            addStartupCapitalProduct({ ...savedProduct, productId: inventoryProduct.id });
    });

    if (!container.querySelectorAll(".startup-capital-product-line").length)
        addStartupCapitalProduct();

    document.getElementById("capitalEvaluationUpdated").textContent = saved.updatedAt
        ? `${saved.status === "SUBMITTED" ? "Submitted" : "Last saved"} ${saved.updatedAt}`
        : "Not saved yet";

    updateStartupCapitalSummary();
}


function updateStartupCapitalProductRow(row) {

    const select = row.querySelector(".startup-capital-product-id");
    const quantityInput = row.querySelector(".startup-capital-quantity");
    const unitValueInput = row.querySelector(".startup-capital-unit-value");
    const product = getAvailableStartupCapitalProducts().find(item => item.id === Number(select.value));

    if (!product) {
        quantityInput.removeAttribute("max");
        unitValueInput.value = "";
        quantityInput.disabled = true;
        row.querySelector(".startup-capital-product-total").textContent = money(0);
        updateStartupCapitalSummary();
        return;
    }

    quantityInput.disabled = false;
    quantityInput.max = product.quantity;
    unitValueInput.value = product.price;
    if (!quantityInput.value)
        quantityInput.value = "1";

    const quantity = Number(quantityInput.value) || 0;
    row.querySelector(".startup-capital-product-total").textContent = money(quantity * product.price);
    updateStartupCapitalSummary();
}


function addStartupCapitalProduct(savedProduct = {}) {

    const container = document.getElementById("startupCapitalProducts");
    if (!container)
        return;

    const row = document.createElement("div");
    row.className = "startup-capital-product-line";

    const productField = document.createElement("div");
    productField.className = "startup-capital-field";
    const productLabel = document.createElement("label");
    productLabel.textContent = "Product in your stock";
    const productSelect = document.createElement("select");
    productSelect.className = "startup-capital-product-id";
    productSelect.setAttribute("aria-label", "Select a product currently in stock");
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = getAvailableStartupCapitalProducts().length
        ? "Select in-stock product"
        : "No priced products in stock";
    productSelect.appendChild(placeholder);
    getAvailableStartupCapitalProducts().forEach(product => {
        const option = document.createElement("option");
        option.value = product.id;
        option.textContent = `${product.name} — ${safe(product.quantity)} available`;
        productSelect.appendChild(option);
    });
    productSelect.addEventListener("change", () => updateStartupCapitalProductRow(row));
    productField.append(productLabel, productSelect);

    const quantityField = document.createElement("div");
    quantityField.className = "startup-capital-field";
    const quantityLabel = document.createElement("label");
    quantityLabel.textContent = "Quantity counted";
    const quantityInput = document.createElement("input");
    quantityInput.type = "number";
    quantityInput.min = "1";
    quantityInput.step = "1";
    quantityInput.value = savedProduct.quantity ?? "";
    quantityInput.className = "startup-capital-quantity";
    quantityInput.disabled = true;
    quantityInput.addEventListener("input", () => updateStartupCapitalProductRow(row));
    quantityField.append(quantityLabel, quantityInput);

    const unitValueField = document.createElement("div");
    unitValueField.className = "startup-capital-field";
    const unitValueLabel = document.createElement("label");
    unitValueLabel.textContent = "Manager-set unit value";
    const unitValueInput = document.createElement("input");
    unitValueInput.type = "number";
    unitValueInput.className = "startup-capital-unit-value";
    unitValueInput.readOnly = true;
    unitValueInput.value = "";
    unitValueField.append(unitValueLabel, unitValueInput);

    const totalField = document.createElement("div");
    totalField.className = "startup-capital-line-total";
    const totalLabel = document.createElement("span");
    totalLabel.textContent = "Line value";
    const total = document.createElement("strong");
    total.className = "startup-capital-product-total";
    total.textContent = money(0);
    totalField.append(totalLabel, total);

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-request-item";
    removeButton.textContent = "Remove";
    removeButton.setAttribute("aria-label", "Remove product from capital evaluation");
    removeButton.addEventListener("click", () => {
        row.remove();
        if (!container.querySelectorAll(".startup-capital-product-line").length)
            addStartupCapitalProduct();
        updateStartupCapitalSummary();
    });

    row.append(productField, quantityField, unitValueField, totalField, removeButton);
    container.appendChild(row);

    if (savedProduct.productId)
        productSelect.value = savedProduct.productId;
    updateStartupCapitalProductRow(row);
}


function updateStartupCapitalSummary() {

    const cashInput = document.getElementById("startupCapitalCash");
    const mobileInput = document.getElementById("startupCapitalMobileMoney");
    const loansInput = document.getElementById("startupCapitalUnpaidLoans");
    const depositInput = document.getElementById("startupCapitalDepositMoney");
    const rows = document.querySelectorAll("#startupCapitalProducts .startup-capital-product-line");
    if (!cashInput)
        return;

    const cash = Math.max(0, Number(cashInput.value) || 0);
    const mobileMoney = Math.max(0, Number(mobileInput?.value) || 0);
    const unpaidLoans = Math.max(0, Number(loansInput?.value) || 0);
    const depositMoney = Math.max(0, Number(depositInput?.value) || 0);
    let productValue = 0;
    let inventoryMismatch = false;
    rows.forEach(row => {
        const productId = Number(row.querySelector(".startup-capital-product-id").value);
        const quantity = Math.max(0, Number(row.querySelector(".startup-capital-quantity").value) || 0);
        const product = getAvailableStartupCapitalProducts().find(item => item.id === productId);
        const unitValue = product ? Number(product.price) : 0;
        const lineValue = quantity * unitValue;

        if ((productId && !product) || (product && quantity > Number(product.quantity)))
            inventoryMismatch = true;

        productValue += lineValue;
        row.querySelector(".startup-capital-product-total").textContent = money(lineValue);
    });

    const total = cash + mobileMoney + depositMoney - unpaidLoans + productValue;
    const assignment = currentUser && businessCapitalAllocations[currentUser.username];
    document.getElementById("assignedCapitalDisplay").textContent = assignment
        ? money(assignment.amount)
        : "Not assigned";
    document.getElementById("startupProductsValue").textContent = money(productValue);
    document.getElementById("startupAssetsTotal").textContent = money(total);

    const varianceValue = document.getElementById("capitalVarianceValue");
    const status = document.getElementById("capitalEvaluationStatus");
    const message = document.getElementById("capitalEvaluationMessage");

    if (!assignment) {
        varianceValue.textContent = "-";
        status.textContent = "Capital not assigned";
        status.className = "capital-status unassigned";
        message.textContent = "Ask the Business Owner to assign your startup capital before evaluating the balance.";
        return;
    }

    if (inventoryMismatch) {
        varianceValue.textContent = "Check quantity";
        status.textContent = "Stock quantity exceeds available stock";
        status.className = "capital-status shortfall";
        message.textContent = "Update the selected products or quantities to match your current in-stock inventory.";
        return;
    }

    const difference = total - Number(assignment.amount);
    if (Math.abs(difference) < 0.005) {
        varianceValue.textContent = money(0);
        status.textContent = "Balanced";
        status.className = "capital-status balanced";
        message.textContent = "Your entered cash and product value match the assigned startup capital.";
    } else if (difference < 0) {
        varianceValue.textContent = `-${money(Math.abs(difference))}`;
        status.textContent = "Shortfall / possible loss";
        status.className = "capital-status shortfall";
        message.textContent = "Your entered cash and product value are below the assigned capital.";
    } else {
        varianceValue.textContent = `+${money(difference)}`;
        status.textContent = "Above assigned capital";
        status.className = "capital-status surplus";
        message.textContent = "Your entered cash and product value exceed the assigned capital.";
    }
}


document.getElementById("startupCapitalCash").addEventListener("input", updateStartupCapitalSummary);
document.getElementById("startupCapitalMobileMoney").addEventListener("input", updateStartupCapitalSummary);
document.getElementById("startupCapitalUnpaidLoans").addEventListener("input", updateStartupCapitalSummary);
document.getElementById("startupCapitalDepositMoney").addEventListener("input", updateStartupCapitalSummary);


function saveStartupCapitalEvaluation(submitToOwner) {

    if (!currentUser || !["CASHIER", "STOCK", "JIBU", ...managedBusinessAccountRoles].includes(currentUser.role)) {
        showToast("Only an eligible assigned business account can save its self-evaluation.", "error");
        return;
    }

    const assignment = businessCapitalAllocations[currentUser.username];
    if (submitToOwner && !assignment) {
        showToast("The Business Owner must assign startup capital before you can submit your evaluation.", "error");
        return;
    }

    const cashAmount = Number(document.getElementById("startupCapitalCash").value);
    const mobileMoneyAvailable = Number(document.getElementById("startupCapitalMobileMoney").value);
    const unpaidLoans = Number(document.getElementById("startupCapitalUnpaidLoans").value);
    const depositMoney = Number(document.getElementById("startupCapitalDepositMoney").value);

    if (!Number.isFinite(cashAmount) || cashAmount < 0 || !Number.isFinite(mobileMoneyAvailable) || mobileMoneyAvailable < 0 || !Number.isFinite(unpaidLoans) || unpaidLoans < 0 || !Number.isFinite(depositMoney) || depositMoney < 0) {
        showToast("Enter valid zero-or-more amounts for cash, mobile money, unpaid loans, and deposit money.", "error");
        return;
    }

    const entriesByProduct = new Map();
    for (const row of document.querySelectorAll("#startupCapitalProducts .startup-capital-product-line")) {
        const productId = Number(row.querySelector(".startup-capital-product-id").value);
        const quantityValue = row.querySelector(".startup-capital-quantity").value;

        if (!productId && !quantityValue)
            continue;

        const quantity = Number(quantityValue);
        const product = getAvailableStartupCapitalProducts().find(item => item.id === productId);

        if (!product) {
            showToast("Select a product that is currently in stock. Out-of-stock products cannot be included.", "error");
            return;
        }

        if (!Number.isInteger(quantity) || quantity <= 0) {
            showToast(`Enter a whole-number quantity greater than zero for ${product.name}.`, "error");
            return;
        }

        const entry = entriesByProduct.get(productId) || {
            productId,
            name: product.name,
            quantity: 0,
            unitValue: Number(product.price),
            totalValue: 0
        };
        entry.quantity += quantity;
        entry.totalValue = entry.quantity * entry.unitValue;
        entriesByProduct.set(productId, entry);
    }

    const entries = [...entriesByProduct.values()];
    for (const entry of entries) {
        const currentProduct = getAvailableStartupCapitalProducts()
            .find(product => product.id === entry.productId);

        if (!currentProduct || entry.quantity > Number(currentProduct.quantity)) {
            showToast(`${entry.name} has only ${Number(currentProduct?.quantity) || 0} available in stock; your evaluation counts ${entry.quantity}.`, "error");
            return;
        }

        entry.unitValue = Number(currentProduct.price);
        entry.totalValue = entry.quantity * entry.unitValue;
    }

    const updatedAt = new Date().toLocaleString();
    const productValue = entries.reduce((total, item) => total + item.totalValue, 0);
    const totalValue = cashAmount + mobileMoneyAvailable + depositMoney - unpaidLoans + productValue;
    const previous = startupCapitalEvaluations[currentUser.username] || {};
    const evaluation = {
        ...previous,
        cashAmount,
        mobileMoneyAvailable,
        unpaidLoans,
        depositMoney,
        products: entries,
        totalValue,
        updatedAt,
        status: submitToOwner ? "SUBMITTED" : "DRAFT"
    };

    if (submitToOwner) {
        const assignedCapital = Number(assignment.amount);
        const difference = totalValue - assignedCapital;
        const result = Math.abs(difference) < .005
            ? "BALANCED"
            : difference < 0 ? "LOSS" : "HIGH_CAPITAL";
        const submissionSnapshot = {
            cashAmount,
            mobileMoneyAvailable,
            unpaidLoans,
            depositMoney,
            products: entries.map(item => ({ ...item })),
            assignedProducts: (assignment.products || []).map(item => ({ ...item })),
            totalValue,
            assignedCapital,
            difference,
            result,
            submittedAt: updatedAt
        };

        evaluation.assignedCapital = assignedCapital;
        evaluation.difference = difference;
        evaluation.result = result;
        evaluation.submittedAt = updatedAt;
        evaluation.submissionSnapshot = submissionSnapshot;

        logActivity(
            "STARTUP_CAPITAL_SUBMITTED",
            `${currentUser.name} submitted a capital evaluation: ${result.replace(/_/g, " ")}, counted ${money(totalValue)} against ${money(assignedCapital)} assigned capital.`
        );
    } else {
        logActivity("STARTUP_CAPITAL_EVALUATED", `${currentUser.name} saved a startup capital evaluation draft totaling ${money(totalValue)}.`);
    }

    startupCapitalEvaluations[currentUser.username] = evaluation;
    saveAllData();
    document.getElementById("capitalEvaluationUpdated").textContent = submitToOwner
        ? `Submitted to Business Owner ${updatedAt}`
        : `Draft saved ${updatedAt}`;
    updateStartupCapitalSummary();
    showToast(submitToOwner ? "Self-evaluation submitted to the Business Owner." : "Self-evaluation draft saved.", "success");
}


function submitStartupCapitalEvaluation() {

    saveStartupCapitalEvaluation(true);
}


document.getElementById("startupCapitalForm").addEventListener("submit", function (event) {
    event.preventDefault();
    saveStartupCapitalEvaluation(false);
});


const TODAY_SALES_ROLES = ["IT", "OWNER", "CASHIER", "JIBU", "MTN EXPRESS SHOP", "AIRTEL MONEY SHOP"];
const TODAY_SALES_LIMIT = 100;

/** Dashboard "Today's Sales": today in the business time zone, for the sales this user may see. */
function renderTodaySales(scopedSales) {

    const section = document.getElementById("dashboardTodaySales");
    if (!section)
        return;

    const visible = Boolean(currentUser && TODAY_SALES_ROLES.includes(currentUser.role));
    section.classList.toggle("hidden", !visible);
    if (!visible)
        return;

    const today = businessDateKey();
    const todaySales = scopedSales
        .filter(sale => saleDayKey(sale) === today)
        .sort((a, b) => (saleTimestamp(b) || 0) - (saleTimestamp(a) || 0));
    const total = todaySales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);

    document.getElementById("dashboardTodaySalesDate").textContent =
        `${new Intl.DateTimeFormat("en-GB", { timeZone: businessTimeZone(), dateStyle: "full" }).format(new Date())} · ${businessTimeZone()} time`;
    document.getElementById("dashboardTodaySalesTotal").textContent = money(total);
    document.getElementById("dashboardTodaySalesCount").textContent = todaySales.length;

    const empty = todaySales.length === 0;
    document.getElementById("dashboardTodaySalesTableWrap").classList.toggle("hidden", empty);
    document.getElementById("dashboardTodaySalesEmpty").classList.toggle("hidden", !empty);

    const note = document.getElementById("dashboardTodaySalesNote");
    note.classList.toggle("hidden", todaySales.length <= TODAY_SALES_LIMIT);
    note.textContent = `Showing the latest ${TODAY_SALES_LIMIT} of ${todaySales.length} sales. See Daily Activities for all of them.`;

    document.getElementById("dashboardTodaySalesList").innerHTML = todaySales
        .slice(0, TODAY_SALES_LIMIT)
        .map(sale => `
            <tr>
                <td>${safe(saleTimeLabel(sale))}</td>
                <td>${safe(sale.cashier || "-")}</td>
                <td>${(sale.items || []).map(item => `${safe(item.name)} × ${Number(item.quantity) || 0}`).join(", ") || "-"}</td>
                <td>${sale.paymentMethod === "MOBILE_MONEY" ? "Mobile money" : "Cash"}</td>
                <td>${money(sale.total || 0)}</td>
            </tr>
        `).join("");
}


function updateDashboard() {

    renderJibuDashboardStock();
    renderAgencyBankDashboard();
    const isOwnProductShop = currentUser && ownProductShopRoles.includes(currentUser.role);
    const isAgencyBanking = currentUser && currentUser.role === "AGENCY BANKING";
    const isJibu = currentUser && currentUser.role === "JIBU";
    const ownInventory = isOwnProductShop || isJibu || isAgencyBanking ? getCashierInventory() : products;
    const ownSales = isOwnProductShop
        ? sales.filter(sale =>
            sale.cashierUsername
                ? sale.cashierUsername === currentUser.username
                : sale.cashier === currentUser.name
        )
        : currentUser && currentUser.role === "CASHIER"
            ? sales.filter(sale =>
                sale.cashierUsername
                    ? sale.cashierUsername === currentUser.username
                    : sale.cashier === currentUser.name
            )
            : sales;

    const managedAccounts = document.getElementById("ownerManagedAccounts");
    if (managedAccounts)
        managedAccounts.classList.toggle("hidden", !currentUser || currentUser.role !== "OWNER");

    const stockManagerCards = document.getElementById("stockManagerDashboardCards");
    if (stockManagerCards)
        stockManagerCards.classList.toggle("hidden", !currentUser || currentUser.role !== "STOCK");

    const workerDashboardCard = document.getElementById("workerDashboardCard");
    if (workerDashboardCard) {
        workerDashboardCard.classList.toggle("hidden", !currentUser || currentUser.role !== "OWNER");
    }

    const workerCountElement = document.getElementById("workerCount");
    if (workerCountElement)
        workerCountElement.textContent = workers.length;


    document
        .getElementById(
            "productCount"
        )
        .textContent =
        ownInventory.length;


    const total =
        ownSales.reduce(
            (sum, sale) =>
                sum + Number(sale.total || 0),
            0
        );


    document
        .getElementById(
            "salesAmount"
        )
        .textContent =
        money(total);

    const salesAmountLabel = document.getElementById("salesAmountLabel");
    if (salesAmountLabel) {
        salesAmountLabel.textContent = currentUser && currentUser.role === "CASHIER"
            ? "My Total Sales"
            : "Total Sales";
    }

    renderTodaySales(ownSales);


    const outOfStockProducts =
        ownInventory.filter(
            product =>
                Number(product.quantity) <= 0
        );


    document
        .getElementById(
            "outStockCount"
        )
        .textContent =
        outOfStockProducts.length;

    const outOfStockCountElement =
        document.getElementById("dashboardOutOfStockCount");

    if (outOfStockCountElement) {
        outOfStockCountElement.textContent =
            `${outOfStockProducts.length} ${outOfStockProducts.length === 1 ? "product" : "products"}`;
    }

    const outOfStockTable =
        document.getElementById("dashboardOutOfStockProducts");

    if (outOfStockTable) {
        outOfStockTable.innerHTML = "";

        outOfStockProducts.forEach(product => {
            const row = document.createElement("tr");

            [
                product.name || "Unnamed product",
                product.category || "—",
                product.priceSet === false ? "NOT SET" : money(product.price),
                product.quantity
            ].forEach(value => {
                const cell = document.createElement("td");
                cell.textContent = String(value);
                row.appendChild(cell);
            });

            outOfStockTable.appendChild(row);
        });
    }

    const outOfStockEmpty =
        document.getElementById("dashboardOutOfStockEmpty");

    if (outOfStockEmpty) {
        outOfStockEmpty.classList.toggle(
            "hidden",
            outOfStockProducts.length > 0
        );
    }

    const outOfStockSection =
        document.getElementById("dashboardOutOfStock");

    if (outOfStockSection) {
        outOfStockSection.classList.toggle(
            "hidden",
            Boolean(currentUser) &&
                ["OWNER", "STOCK", "CASHIER", "AGENCY BANKING"].includes(currentUser.role)
        );
    }


    /* NEW: role-based dashboard adjustments */

    ["productCount", "salesAmount", "outStockCount"].forEach(elementId => {
        const metric = document.getElementById(elementId);
        const card = metric && metric.closest(".dashboard-card");

        if (card) {
            card.style.display = currentUser &&
                managedBusinessAccountRoles.includes(currentUser.role) &&
                !ownProductShopRoles.includes(currentUser.role)
                ? "none"
                : "";
        }
    });


    if (currentUser && currentUser.role === "STOCK") {

        const today = todayKey();

        const addedToday =
            activityLog.filter(entry =>
                entry.type === "PRODUCT_ADDED" &&
                entry.by === currentUser.name &&
                entry.dateKey === today
            ).length;

        const pendingRequests =
            stockRequests.filter(request =>
                request.status === "PENDING"
            ).length;

        const approvedToday = getStockManagerApprovedToday().length;
        const approvedAmountToday = getStockManagerApprovedToday()
            .reduce((total, request) => total + Number(request.totalAmount || 0), 0);


        const stockAddedTodayEl =
            document.getElementById("stockAddedTodayCount");

        if (stockAddedTodayEl)
            stockAddedTodayEl.textContent = addedToday;


        const pendingRequestsEl =
            document.getElementById("pendingRequestsCount");

        if (pendingRequestsEl)
            pendingRequestsEl.textContent = pendingRequests;


        const approvedRequestsEl =
            document.getElementById("approvedRequestsCount");

        if (approvedRequestsEl)
            approvedRequestsEl.textContent = approvedToday;

        const approvedRequestsAmountEl =
            document.getElementById("approvedRequestsAmount");

        if (approvedRequestsAmountEl)
            approvedRequestsAmountEl.textContent = money(approvedAmountToday);

    }

}


/* =========================================================
   SAVE DATABASE
========================================================= */

function saveAllData() {
    const state = {
        bar_products: products,
        bar_cashier_inventories: cashierInventories,
        bar_jibu_startup_materials: jibuStartupMaterials,
        bar_business_capital_allocations: businessCapitalAllocations,
        bar_startup_capital_evaluations: startupCapitalEvaluations,
        bar_sales: sales,
        bar_purchase_orders: purchaseOrders,
        bar_business: business,
        bar_stock_requests: stockRequests,
        bar_activity_log: activityLog,
        bar_business_reports: businessReports,
        bar_agency_banks: agencyBanks,
        bar_stock_profit_reports: stockProfitReports
    };

    return window.backendSaveState(state).then(() => true).catch(error => {
        console.error("Could not save application data:", error);
        showToast(`Data could not be saved to the server. ${error.message}`, "error");
        return false;
    });
}


/* =========================================================
   MONEY FORMAT
========================================================= */

function money(value) {

    return Number(value)
        .toLocaleString("en-US")
        + " RWF";

}


/* =========================================================
   HTML SECURITY
========================================================= */

function safe(value) {

    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");

}


/* =========================================================
   LOGOUT
========================================================= */

async function logout() {

    clearTimeout(inactivityTimer);
    hideSessionExpiryWarning();
    try {
        await window.backendRequest("auth/logout", { method: "POST", body: {} });
    } catch (error) {
        console.error("Server logout failed:", error);
        showToast(`Could not sign out from the server. ${error.message}`, "error");
        return;
    }

    currentUser = null;
    localStorage.removeItem("bar_current_user");
    localStorage.removeItem(SESSION_LAST_ACTIVITY_KEY);
    location.reload();

}


/* =========================================================
   DATE AND TIME
========================================================= */

function updateDateTime() {

    const element =
        document.getElementById(
            "dateTime"
        );


    function update() {

        element.textContent =
            new Date().toLocaleString();

    }


    update();

    setInterval(
        update,
        1000
    );

}


/* =========================================================
   NEW: CASHIER STOCK REQUEST
========================================================= */

function resolveStockRequestSelection(selectionId) {

    if (!currentUser)
        return null;

    if (ownProductShopRoles.includes(currentUser.role)) {
        const source = `${currentUser.role.replace(/ /g, "_")}_OWN`;
        const shopProduct = getCashierInventory().find(item =>
            String(item.id) === String(selectionId) &&
            item.ownerUsername === currentUser.username &&
            item.source === source
        );

        if (!shopProduct || shopProduct.centralProductId == null)
            return null;

        const catalogProduct = products.find(item =>
            String(item.id) === String(shopProduct.centralProductId)
        );
        if (!catalogProduct || isCashierOrJibuRegisteredProduct(catalogProduct))
            return null;

        return { catalogProduct, shopProduct };
    }

    const catalogProduct = products.find(item =>
        String(item.id) === String(selectionId)
    );
    return catalogProduct ? { catalogProduct, shopProduct: null } : null;

}


function getRequestableStockProducts() {

    if (!currentUser)
        return [];

    if (ownProductShopRoles.includes(currentUser.role)) {
        return getCashierInventory()
            .filter(item =>
                item.ownerUsername === currentUser.username &&
                item.source === `${currentUser.role.replace(/ /g, "_")}_OWN`
            )
            .map(shopProduct => {
                const selection = resolveStockRequestSelection(shopProduct.id);
                return selection
                    ? { selectionId: shopProduct.id, ...selection }
                    : null;
            })
            .filter(Boolean);
    }

    const catalogProducts = currentUser.role === "JIBU"
        ? products.filter(product => String(product.category || "").trim().toUpperCase() === "JIBU")
        : products;

    return catalogProducts.map(catalogProduct => ({
        selectionId: catalogProduct.id,
        catalogProduct,
        shopProduct: null
    }));

}


function loadCashierRequestProducts() {

    const container = document.getElementById("requestItems");

    if (!container)
        return;

    const requestableProducts = getRequestableStockProducts();

    if (!container.querySelectorAll(".stock-request-line").length)
        addStockRequestLine();

    container.querySelectorAll(".request-product").forEach(select => {
        const selectedId = select.value;
        select.innerHTML = "";

        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "Select Product";
        select.appendChild(placeholder);

        requestableProducts.forEach(({ selectionId, catalogProduct, shopProduct }) => {
            const option = document.createElement("option");
            option.value = String(selectionId);
            const displayedPrice = catalogProduct.priceSet === false
                ? Number(catalogProduct.proposedPrice) || 0
                : catalogProduct.price;
            const productLabel = shopProduct
                ? `${shopProduct.name} (central stock: ${catalogProduct.name})`
                : catalogProduct.name;
            option.textContent = catalogProduct.priceSet === false && !displayedPrice
                ? `${productLabel} - Price not set`
                : `${productLabel} - ${money(displayedPrice)}`;
            select.appendChild(option);
        });

        if (currentUser && currentUser.role === "JIBU" && !requestableProducts.length) {
            placeholder.textContent = "No JIBU products available";
            placeholder.disabled = true;
        } else if (currentUser && ownProductShopRoles.includes(currentUser.role) &&
            !requestableProducts.length) {
            placeholder.textContent = "No registered products linked to central stock";
            placeholder.disabled = true;
        }

        select.value = selectedId;
    });

    updateRequestTotal();

}


function isCashierOrJibuRegisteredProduct(product) {

    const category = String(product.category || "").trim().toUpperCase();
    if (category === "CASHIER" || category === "JIBU")
        return true;

    const creator = workers.find(worker => worker.username === product.createdBy);
    return Boolean(creator && ["CASHIER", "JIBU"].includes(creator.role));

}


function addStockRequestLine() {

    const container = document.getElementById("requestItems");

    if (!container)
        return;

    const row = document.createElement("div");
    row.className = "stock-request-item stock-request-line";

    const productField = document.createElement("div");
    productField.className = "stock-request-field";
    const productLabel = document.createElement("label");
    productLabel.textContent = "Product";
    const select = document.createElement("select");
    select.className = "request-product";
    select.setAttribute("aria-label", "Product to request");
    select.addEventListener("change", updateRequestTotal);
    productField.append(productLabel, select);

    const quantityField = document.createElement("div");
    quantityField.className = "stock-request-field";
    const quantityLabel = document.createElement("label");
    quantityLabel.textContent = "Quantity";
    const quantity = document.createElement("input");
    quantity.className = "request-quantity";
    quantity.type = "number";
    quantity.min = "1";
    quantity.value = "1";
    quantity.addEventListener("input", updateRequestTotal);
    quantityField.append(quantityLabel, quantity);

    const totalField = document.createElement("div");
    totalField.className = "stock-request-field stock-request-line-total-wrap";
    const totalLabel = document.createElement("span");
    totalLabel.className = "stock-request-line-total-label";
    totalLabel.textContent = "Line total";
    const lineTotal = document.createElement("span");
    lineTotal.className = "request-line-total stock-request-line-total";
    lineTotal.textContent = "0 RWF";
    totalField.append(totalLabel, lineTotal);

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-request-item";
    removeButton.textContent = "Remove";
    removeButton.setAttribute("aria-label", "Remove product request line");
    removeButton.addEventListener("click", () => {
        row.remove();
        if (!container.querySelectorAll(".stock-request-line").length)
            addStockRequestLine();
        updateRequestTotal();
    });

    row.append(productField, quantityField, totalField, removeButton);
    container.appendChild(row);

    loadCashierRequestProducts();
}


function updateRequestTotal() {

    const container = document.getElementById("requestItems");
    const totalEl = document.getElementById("requestTotalAmount");
    const countEl = document.getElementById("requestProductCount");

    if (!container || !totalEl)
        return;

    let total = 0;
    let selectedCount = 0;

    container.querySelectorAll(".stock-request-line").forEach(row => {
        const selection = resolveStockRequestSelection(row.querySelector(".request-product").value);
        const quantity = Number(row.querySelector(".request-quantity").value) || 0;
        const product = selection?.catalogProduct;
        const lineTotal = row.querySelector(".request-line-total");

        if (product)
            selectedCount += 1;

        const unitPrice = product
            ? product.priceSet === false
                ? Number(product.proposedPrice) || 0
                : product.price
            : 0;

        if (product && product.priceSet === false && !unitPrice) {
            lineTotal.textContent = "Price not set";
            return;
        }

        const subtotal = product ? unitPrice * quantity : 0;
        total += subtotal;
        lineTotal.textContent = money(subtotal);
    });

    totalEl.textContent = money(total);

    if (countEl)
        countEl.textContent = selectedCount;

}


function submitStockRequest() {

    if (!currentUser || !stockRequestRoles.includes(currentUser.role))
        return;

    const container = document.getElementById("requestItems");
    const rows = [...container.querySelectorAll(".stock-request-line")];
    const requestedQuantities = new Map();

    for (const row of rows) {
        const selectionId = row.querySelector(".request-product").value;
        const quantity = Number(row.querySelector(".request-quantity").value);
        const selection = resolveStockRequestSelection(selectionId);

        if (!selection) {
            showToast("Select a valid product for every request line, or remove the empty line.", "error");
            return;
        }

        const { catalogProduct: product, shopProduct } = selection;

        if (currentUser.role === "JIBU" && String(product.category || "").toUpperCase() !== "JIBU") {
            showToast("JIBU can only request products in the JIBU category.", "error");
            return;
        }

        if (!Number.isFinite(quantity) || quantity <= 0) {
            showToast(`Enter a valid quantity for ${product.name}.`, "error");
            return;
        }

        const unitPrice = product.priceSet === false
            ? Number(product.proposedPrice)
            : product.price;

        if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
            showToast(`The Stock Manager must set a price for ${product.name} before you can request it.`, "error");
            return;
        }

        const requestKey = shopProduct
            ? `shop:${String(shopProduct.id)}`
            : `catalog:${String(product.id)}`;
        const request = requestedQuantities.get(requestKey) || {
            productId: product.id,
            shopProductId: shopProduct?.id ?? null,
            productName: shopProduct?.name || product.name,
            quantity: 0
        };
        request.quantity += quantity;
        requestedQuantities.set(requestKey, request);
    }

    const batchId = Date.now();
    const dateTime = new Date().toLocaleString();
    const requests = [...requestedQuantities.values()].map((requestedProduct, index) => {
        const product = products.find(item =>
            String(item.id) === String(requestedProduct.productId)
        );
        const unitPrice = product.priceSet === false
            ? Number(product.proposedPrice)
            : product.price;
        let requestId = batchId + index;

        while (stockRequests.some(request => request.id === requestId))
            requestId += 1;

        return {
            id: requestId,
            batchId,
            productId: product.id,
            shopProductId: requestedProduct.shopProductId,
            centralProductName: requestedProduct.shopProductId === null ? undefined : product.name,
            productName: requestedProduct.productName,
            quantity: requestedProduct.quantity,
            unitPrice,
            proposedPrice: product.priceSet === false ? unitPrice : undefined,
            totalAmount: unitPrice * requestedProduct.quantity,
            requestedBy: currentUser.name,
            requestedByUsername: currentUser.username,
            requestedByRole: currentUser.role,
            status: "PENDING",
            reviewerRole: ownerRoutedStockRequestRoles.includes(currentUser.role)
                ? "OWNER"
                : "STOCK",
            dateKey: todayKey(),
            dateTime
        };
    });

    if (!requests.length) {
        showToast("Add at least one product to the request.", "error");
        return;
    }

    stockRequests.push(...requests);
    logActivity(
        "STOCK_REQUEST_CREATED",
        `${currentUser.name} requested ${requests.length} product(s) (${money(requests.reduce((sum, request) => sum + request.totalAmount, 0))})`
    );

    saveAllData();
    container.innerHTML = "";
    addStockRequestLine();
    renderMyStockRequests();
    const reviewer = ownerRoutedStockRequestRoles.includes(currentUser.role)
        ? "Business Owner"
        : "Stock Manager";
    showToast(`${requests.length} product request(s) sent to the ${reviewer}.`, "success");
}


function renderMyStockRequests() {

    if (!currentUser)
        return;

    const myRequests = stockRequests
        .filter(request =>
            request.requestedByUsername
                ? request.requestedByUsername === currentUser.username
                : request.requestedBy === currentUser.name
        )
        .slice()
        .reverse();

    const table = document.getElementById("cashierRequestsTable");
    if (table) {
        table.innerHTML = myRequests.length
            ? myRequests.map(request => `
                <tr>
                    <td>${safe(request.dateTime)}</td>
                    <td>${safe(request.productName)}</td>
                    <td>${safe(request.quantity)}</td>
                    <td>${money(request.totalAmount)}</td>
                    <td>${safe(request.status)}</td>
                    <td>${safe(request.approvedBy || "-")}</td>
                </tr>
            `).join("")
            : `<tr><td colspan="6">No stock requests yet.</td></tr>`;
    }

    const list = document.getElementById("myStockRequestsList");
    if (!list)
        return;

    list.innerHTML = "";
    if (!myRequests.length) {
        list.innerHTML = "<p>No stock requests yet.</p>";
        return;
    }

    myRequests.forEach(request => {
        const div = document.createElement("div");
        div.className = "status-card";
        div.innerHTML = `
            <h3>${safe(request.productName)}</h3>
            <p>Quantity: <b>${safe(request.quantity)}</b></p>
            <p>Total to pay: <b>${money(request.totalAmount)}</b></p>
            <p>Requested: ${safe(request.dateTime)}</p>
            <span class="${request.status === "APPROVED" ? "status-available" : request.status === "REJECTED" ? "status-empty" : ""}">${safe(request.status)}</span>
        `;
        list.appendChild(div);
    });
}


function renderCashierStock() {

    const table = document.getElementById("cashierStockTable");
    if (!table || !currentUser || !stockInventoryRoles.includes(currentUser.role))
        return;

    document.getElementById("inventoryCreateProductButton")
        ?.classList.toggle("hidden", ownProductShopRoles.includes(currentUser.role));
    document.getElementById("ownShopAddProductButton")
        ?.classList.toggle("hidden", !ownProductShopRoles.includes(currentUser.role));
    document.getElementById("cashierStockRequestButton")
        ?.classList.toggle("hidden", !stockRequestRoles.includes(currentUser.role));
    document.getElementById("cashierInventoryExportButton")
        ?.classList.toggle("hidden", currentUser.role !== "CASHIER");

    const inventory = getCashierInventory();
    table.innerHTML = inventory.length
        ? inventory.map(product => {
            const productId = JSON.stringify(String(product.id)).replace(/"/g, "&quot;");

            return `
            <tr>
                <td>
                    <div class="inventory-product">
                        ${product.image ? `<img class="inventory-product-photo" src="${safe(product.image)}" alt="">` : ""}
                        <b>${safe(product.name)}</b>
                    </div>
                </td>
                <td>${safe(product.category || "-")}</td>
                <td>${product.priceSet === false ? (product.proposedPrice ? `${money(product.proposedPrice)} (pending)` : "NOT SET") : money(product.price)}</td>
                <td>${safe(product.quantity)}</td>
                <td class="${product.quantity > 0 ? "available" : "out-stock"}">
                    ${product.quantity > 0 ? "AVAILABLE" : "OUT OF STOCK"}
                </td>
                <td>${ownProductShopRoles.includes(currentUser.role)
                    ? product.source === `${currentUser.role.replace(/ /g, "_")}_OWN`
                        ? `<button type="button" class="action-button" onclick="openOwnShopProductModal(${productId})">Edit</button>
                            <button type="button" class="action-button remove" onclick="deleteOwnShopProduct(${productId})">Delete</button>`
                        : `<button type="button" class="action-button" onclick="returnOwnShopStock(${productId})">Return to Business Stock</button>`
                    : "No actions available"}</td>
            </tr>
        `;
        }).join("")
        : `<tr><td colspan="6">No products in your stock.</td></tr>`;
}

async function deleteOwnShopProduct(productId) {

    if (!currentUser || !ownProductShopRoles.includes(currentUser.role))
        return;

    const inventory = getCashierInventory();
    const productIndex = inventory.findIndex(item =>
        item.id === productId &&
        item.ownerUsername === currentUser.username &&
        item.source === `${currentUser.role.replace(/ /g, "_")}_OWN`
    );
    const product = inventory[productIndex];

    if (!product || !(await confirmDialog(`${product.name} will be removed from your own stock.`, { title: "Delete this product?", confirmLabel: "Delete product", danger: true })))
        return;

    inventory.splice(productIndex, 1);
    saveAllData();
    renderCashierStock();
    loadCashierProducts();
    renderStockStatus();
    updateDashboard();
}

async function returnOwnShopStock(productId) {

    if (!currentUser || !ownProductShopRoles.includes(currentUser.role))
        return;

    const inventory = getCashierInventory();
    const personalProduct = inventory.find(item => item.id === productId);
    const businessProduct = products.find(item => item.id === productId);

    if (!personalProduct || !businessProduct) {
        showToast("The stock item could not be found in both inventories.", "error");
        return;
    }

    if (personalProduct.source && personalProduct.source.endsWith("_OWN")) {
        showToast("Products created in your own shop stock cannot be returned to the Stock Manager catalog.", "error");
        return;
    }

    if (!(await confirmDialog(`${personalProduct.quantity} ${personalProduct.name} will move from your stock back to business stock.`, { title: "Return stock?", confirmLabel: "Return stock" })))
        return;

    businessProduct.quantity = (Number(businessProduct.quantity) || 0) + (Number(personalProduct.quantity) || 0);
    inventory.splice(inventory.indexOf(personalProduct), 1);

    logActivity(
        `${currentUser.role.replace(/ /g, "_")}_STOCK_RETURNED`,
        `${currentUser.name} returned ${personalProduct.quantity} ${personalProduct.name} to business stock.`
    );
    saveAllData();
    renderCashierStock();
    loadCashierProducts();
    renderStock();
    renderOwnerStock();
    renderStockStatus();
    updateDashboard();
}


async function removeFromCashierStock(productId) {

    if (!currentUser || !salesInventoryRoles.includes(currentUser.role))
        return;

    const inventory = getCashierInventory();
    const productIndex = inventory.findIndex(product =>
        String(product.id) === String(productId)
    );
    const product = inventory[productIndex];

    if (!product) {
        showToast("The selected product could not be found in your stock. Refresh the page and try again.", "error");
        return;
    }

    if (!(await confirmDialog(`${product.name} will be removed from your personal stock. The business catalog product is not affected.`, { title: "Delete from your stock?", confirmLabel: "Delete", danger: true })))
        return;

    inventory.splice(productIndex, 1);
    saveAllData();
    renderCashierStock();
    loadCashierProducts();
    renderStockStatus();
    updateDashboard();
}


function renderCashierDailyActivity() {

    if (!currentUser)
        return;

    ensureReportDateFilter("cashierActivityDates", renderCashierDailyActivity, true);
    const { days, error } = readReportDateFilter("cashierActivityDates");
    const daySet = new Set(days || []);
    const salesTable = document.getElementById("cashierDailySalesTable");
    const requestsTable = document.getElementById("cashierDailyRequestsTable");
    const emptyText = what => error || `No ${what} for the selected dates.`;

    const periodSales = sales
        .filter(sale =>
            (sale.cashierUsername
                ? sale.cashierUsername === currentUser.username
                : sale.cashier === currentUser.name) && daySet.has(saleDayKey(sale))
        )
        .slice()
        .reverse();

    const periodRequests = stockRequests
        .filter(request =>
            (request.requestedByUsername
                ? request.requestedByUsername === currentUser.username
                : request.requestedBy === currentUser.name) && daySet.has(request.dateKey)
        )
        .slice()
        .reverse();

    const perDay = new Map((days || []).map(day => [day, { count: 0, total: 0 }]));
    periodSales.forEach(sale => {
        const entry = perDay.get(saleDayKey(sale));
        entry.count += 1;
        entry.total += Number(sale.total || 0);
    });
    const periodTotal = periodSales.reduce((total, sale) => total + Number(sale.total || 0), 0);

    document.getElementById("cashierPeriodSalesCount").textContent = periodSales.length;
    document.getElementById("cashierPeriodSalesTotal").textContent = money(periodTotal);
    document.getElementById("cashierPeriodDays").textContent = perDay.size;
    renderDayBreakdown(
        "cashierDailyBreakdown",
        [...perDay.entries()].map(([day, entry]) => ({ date: day, cells: [entry.count, money(entry.total)] })),
        [periodSales.length, money(periodTotal)],
        emptyText("sales")
    );

    if (salesTable) {
        salesTable.innerHTML = periodSales.length
            ? periodSales.map(sale => `
                <tr>
                    <td>${safe(sale.date)}</td>
                    <td>${sale.items.map(item => `${safe(item.name)} x ${safe(item.quantity)}`).join(", ")}</td>
                    <td>${money(sale.total)}</td>
                    <td>${money(sale.paid)}</td>
                    <td>${money(sale.change)}</td>
                </tr>
            `).join("")
            : `<tr><td colspan="5">${safe(emptyText("sales"))}</td></tr>`;
    }

    if (requestsTable) {
        requestsTable.innerHTML = periodRequests.length
            ? periodRequests.map(request => `
                <tr>
                    <td>${safe(request.dateTime)}</td>
                    <td>${safe(request.productName)}</td>
                    <td>${safe(request.quantity)}</td>
                    <td>${money(request.totalAmount)}</td>
                    <td>${safe(request.status)}</td>
                    <td>${safe(request.approvedBy || "-")}</td>
                </tr>
            `).join("")
            : `<tr><td colspan="6">${safe(emptyText("stock requests"))}</td></tr>`;
    }
}


/* =========================================================
   NEW: STOCK MANAGER - REQUESTED STOCK
========================================================= */

function isOwnerRoutedStockRequest(request) {
    return request.reviewerRole === "OWNER";
}

function renderStockRequestRows(table, requests) {
    if (!table)
        return;

    table.innerHTML = "";
    const sorted = requests.slice().reverse();
    if (sorted.length === 0) {
        table.innerHTML = `<tr><td colspan="7">No stock requests found.</td></tr>`;
        return;
    }

    sorted.forEach(request => {

        const row =
            document.createElement("tr");

        row.innerHTML = `

            <td>${safe(request.dateTime)}</td>

            <td>${safe(request.requestedBy)}</td>

            <td>
                <button class="action-button edit" onclick="viewStockRequestDetails(${jsArg(request.id)})">
                    ${safe(request.productName)}
                </button>
            </td>

            <td>${safe(request.quantity)}</td>

            <td>${money(request.totalAmount)}</td>

            <td class="${request.status === "APPROVED"
                ? "available"
                : request.status === "REJECTED"
                    ? "out-stock"
                    : ""
            }">${safe(request.status)}</td>

            <td>
                ${request.status === "PENDING"
                ? `
                        <button class="action-button increase" onclick="approveStockRequest(${jsArg(request.id)})">Approve</button>
                        <button class="action-button remove" onclick="rejectStockRequest(${jsArg(request.id)})">Reject</button>
                    `
                : "-"
            }
            </td>

        `;

        table.appendChild(row);

    });

}

function renderStockRequests() {
    renderStockRequestRows(
        document.getElementById("stockRequestsTable"),
        stockRequests.filter(request => !isOwnerRoutedStockRequest(request))
    );
}

function renderOwnerStockRequests() {
    if (!currentUser || currentUser.role !== "OWNER")
        return;

    renderStockRequestRows(
        document.getElementById("ownerStockRequestsTable"),
        stockRequests.filter(isOwnerRoutedStockRequest)
    );
}


function viewStockRequestDetails(id) {

    const request = stockRequests.find(item => item.id === id);
    if (!currentUser || !request ||
        (currentUser.role === "OWNER" && !isOwnerRoutedStockRequest(request)) ||
        (currentUser.role === "STOCK" && isOwnerRoutedStockRequest(request)) ||
        !["OWNER", "STOCK"].includes(currentUser.role))
        return;

    const content = document.getElementById("stockRequestDetailContent");
    const modal = document.getElementById("stockRequestDetailModal");

    if (!content || !modal)
        return;

    const product = products.find(item => item.id === request.productId);
    const fields = [
        ["Request ID", request.batchId || request.id],
        ["Requested by", request.requestedBy],
        ["Product", request.productName],
        ["Category", product?.category || "-"],
        ["Quantity requested", request.quantity],
        [product && product.priceSet === false ? "Proposed unit price" : "Unit price", money(request.proposedPrice || request.unitPrice || 0)],
        ["Total amount", money(request.totalAmount)],
        ["Requested at", request.dateTime],
        ["Status", request.status],
        ["Reviewed by", request.approvedBy || "-"],
        ["Reviewed at", request.approvedDateTime || "-"]
    ];

    content.innerHTML = `${product?.image
        ? `<img class="request-detail-product-photo" src="${safe(product.image)}" alt="${safe(product.name)}">`
        : ""}${fields.map(([label, value]) => `
        <p><strong>${safe(label)}:</strong> ${safe(value)}</p>
    `).join("")}`;

    modal.classList.remove("hidden");
}


function closeStockRequestDetails() {

    document
        .getElementById("stockRequestDetailModal")
        .classList.add("hidden");
}


async function approveStockRequest(id) {

    const request =
        stockRequests.find(r => r.id === id);

    if (!currentUser || !request || request.status !== "PENDING" ||
        (currentUser.role === "OWNER" && !isOwnerRoutedStockRequest(request)) ||
        (currentUser.role === "STOCK" && isOwnerRoutedStockRequest(request)) ||
        !["OWNER", "STOCK"].includes(currentUser.role))
        return;

    const product =
        products.find(p => p.id === request.productId);

    if (!product) {

        showToast("This product no longer exists.", "error");

        return;

    }

    const approvedPrice = product.priceSet === false
        ? Number(request.proposedPrice)
        : product.price;

    if (!Number.isFinite(approvedPrice) || approvedPrice <= 0) {
        showToast("Set a valid product price before approving this stock request.", "error");
        return;
    }

    if (product.quantity < request.quantity) {
        showToast(`Not enough manager stock. Available: ${product.quantity}.`, "error");
        return;
    }

    const confirmation = product.priceSet === false
        ? `Accept the proposed price of ${money(approvedPrice)} and transfer ${safe(request.quantity)} x ${product.name} to ${request.requestedBy}'s stock?`
        : `Approve and transfer ${safe(request.quantity)} x ${product.name} to ${request.requestedBy}'s stock?`;

    if (!(await confirmDialog(confirmation, { title: "Approve stock request?", confirmLabel: "Approve and transfer" })))
        return;

    product.price = approvedPrice;
    product.priceSet = true;
    product.quantity -= request.quantity;

    const cashierInventory = getCashierInventory(
        request.requestedByUsername,
        request.requestedBy
    );
    const cashierProduct = cashierInventory.find(item => item.id === product.id);

    if (cashierProduct) {
        cashierProduct.quantity += request.quantity;
        cashierProduct.price = approvedPrice;
        cashierProduct.priceSet = true;
    } else {
        cashierInventory.push({
            id: product.id,
            name: product.name,
            category: product.category,
            price: approvedPrice,
            priceSet: true,
            quantity: request.quantity
        });
    }

    request.unitPrice = approvedPrice;
    request.totalAmount = approvedPrice * request.quantity;

    request.status = "APPROVED";
    request.approvedBy = currentUser.name;
    request.approvedByUsername = currentUser.username;
    request.approvedDateTime = new Date().toLocaleString();
    request.approvedDateKey = todayKey();

    logActivity(
        "STOCK_REQUEST_APPROVED",
        `${currentUser.name} approved ${request.quantity} x ${product.name} requested by ${request.requestedBy}`
    );

    saveAllData();

    renderStockRequests();
    renderOwnerStockRequests();

    refreshStockPages();

}


async function rejectStockRequest(id) {

    const request =
        stockRequests.find(r => r.id === id);

    if (!currentUser || !request || request.status !== "PENDING" ||
        (currentUser.role === "OWNER" && !isOwnerRoutedStockRequest(request)) ||
        (currentUser.role === "STOCK" && isOwnerRoutedStockRequest(request)) ||
        !["OWNER", "STOCK"].includes(currentUser.role))
        return;

    if (!(await confirmDialog("The requester will see that it was rejected.", { title: "Reject this stock request?", confirmLabel: "Reject", danger: true })))
        return;

    request.status = "REJECTED";
    request.approvedBy = currentUser.name;
    request.approvedByUsername = currentUser.username;
    request.approvedDateTime = new Date().toLocaleString();
    request.approvedDateKey = todayKey();

    logActivity(
        "STOCK_REQUEST_REJECTED",
        `${currentUser.name} rejected ${request.quantity} x ${request.productName} requested by ${request.requestedBy}`
    );

    saveAllData();

    renderStockRequests();
    renderOwnerStockRequests();
    updateDashboard();

}


/* =========================================================
   NEW: OWNER - DAILY ACTIVITIES
========================================================= */

function openManagedAccountReports(role) {

    if (!currentUser || currentUser.role !== "OWNER" || !managedBusinessAccountRoles.includes(role))
        return;

    selectedManagedAccountRole = role;
    const title = document.getElementById("managedAccountReportsTitle");

    if (title)
        title.textContent = `${role} Reports`;

    const filter = ensureReportDateFilter("managedAccountReportDates", renderManagedAccountReports, false);
    if (filter && readReportDateFilter("managedAccountReportDates", true).days === null)
        setReportDateRange("managedAccountReportDates", businessDateKey(), businessDateKey());

    showPage("managedAccountReportsPage");
}

function openAllManagedAccountReports() {

    if (!currentUser || currentUser.role !== "OWNER")
        return;

    selectedManagedAccountRole = "ALL";
    const title = document.getElementById("managedAccountReportsTitle");

    if (title)
        title.textContent = "All Business Account Reports";

    if (ensureReportDateFilter("managedAccountReportDates", renderManagedAccountReports, false))
        setReportDateRange("managedAccountReportDates", "", "");

    showPage("managedAccountReportsPage");
}


function renderManagedAccountReports() {

    if (!currentUser || currentUser.role !== "OWNER")
        return;

    ensureReportDateFilter("managedAccountReportDates", renderManagedAccountReports, false);
    const { days, error } = readReportDateFilter("managedAccountReportDates", true);
    const daySet = days ? new Set(days) : null;
    const table = document.getElementById("managedAccountReportsTable");
    const reports = businessReports.filter(report =>
        (selectedManagedAccountRole === "ALL"
            ? managedBusinessAccountRoles.includes(report.accountRole)
            : report.accountRole === selectedManagedAccountRole) &&
        (!daySet || daySet.has(report.reportDate))
    );
    const sortedReports = reports.slice().sort((a, b) =>
        (b.reportDate || "").localeCompare(a.reportDate || "") ||
        (b.submittedAt || "").localeCompare(a.submittedAt || "")
    );

    document.getElementById("managedReportCount").textContent = reports.length;
    document.getElementById("managedReportIncome").textContent = money(
        reports.reduce((total, report) => total + Number(report.totalReceived || 0), 0)
    );
    document.getElementById("managedReportExpenses").textContent = money(
        reports.reduce((total, report) => total + Number(report.totalExpenses || 0), 0)
    );

    // Selected days (or, with no selection, every day that has a report), newest first.
    const breakdownDays = (days || [...new Set(reports.map(report => report.reportDate).filter(Boolean))].sort()).slice().reverse();
    const perDay = new Map(breakdownDays.map(day => [day, { count: 0, received: 0, expenses: 0 }]));
    reports.forEach(report => {
        const entry = perDay.get(report.reportDate);
        if (!entry)
            return;
        entry.count += 1;
        entry.received += Number(report.totalReceived || 0);
        entry.expenses += Number(report.totalExpenses || 0);
    });
    const sumOf = key => [...perDay.values()].reduce((total, entry) => total + entry[key], 0);
    renderDayBreakdown(
        "managedReportBreakdown",
        breakdownDays.map(day => {
            const entry = perDay.get(day);
            return { date: day, cells: [entry.count, money(entry.received), money(entry.expenses)] };
        }),
        [sumOf("count"), money(sumOf("received")), money(sumOf("expenses"))],
        error || "No reports submitted yet."
    );

    table.innerHTML = sortedReports.length
        ? sortedReports.map(report => {
            const transactionDetails = (report.transactions || []).map(transaction => {
                const type = transaction.type === "INCOME" ? "Money received" : "Expense";
                const description = transaction.transactionName || transaction.description || "Transaction";
                const transactionInfo = [
                    transaction.category ? safe(transaction.category) : "",
                    transaction.count !== undefined && transaction.count !== null
                        ? `${safe(transaction.count)} transactions`
                        : ""
                ].filter(Boolean).join(" · ");

                return `<div><strong>${type}:</strong> ${safe(description)}${transactionInfo ? ` (${transactionInfo})` : ""} — ${money(transaction.amount)}</div>`;
            }).join("");
            const notes = report.notes
                ? `<div><strong>Notes:</strong> ${safe(report.notes)}</div>`
                : "";
            const details = [transactionDetails, notes].filter(Boolean).join("");

            return `
                <tr>
                    <td>${safe(report.accountRole)}</td>
                    <td>${safe(report.reportDate || "-")}</td>
                    <td>${safe(report.submittedBy || "Former User")}</td>
                    <td>${safe(report.submittedAt || "-")}</td>
                    <td>${report.recordType === "LPBG_AGENCY_DAILY" ? "-" : money(report.openingBalance)}</td>
                    <td>${money(report.totalReceived)}</td>
                    <td>${money(report.totalExpenses)}</td>
                    <td>${report.recordType === "LPBG_AGENCY_DAILY" ? "-" : money(report.closingBalance)}</td>
                    <td class="managed-report-details">${details || "-"}</td>
                </tr>
            `;
        }).join("")
        : `<tr><td colspan="9">${error ? safe(error) : `No reports submitted${days ? " for the selected dates" : ""}.`}</td></tr>`;
}


function printManagedAccountReports() {

    if (!currentUser || currentUser.role !== "OWNER")
        return;

    document.body.classList.add("print-managed-reports");
    window.addEventListener("afterprint", () => {
        document.body.classList.remove("print-managed-reports");
    }, { once: true });
    window.print();
}


function getAgencyBanks() {

    if (!currentUser || currentUser.role !== "AGENCY BANKING" || !currentUser.username)
        return [];

    if (!Array.isArray(agencyBanks[currentUser.username]))
        agencyBanks[currentUser.username] = [];

    return agencyBanks[currentUser.username];
}


function renderAgencyBankDashboard() {

    const section = document.getElementById("agencyBankDashboard");
    const container = document.getElementById("agencyBankDashboardCards");
    const totalElement = document.getElementById("agencyBankTotalBalance");

    if (!section || !container || !totalElement)
        return;

    const isAgencyBanking = currentUser && currentUser.role === "AGENCY BANKING";
    section.classList.toggle("hidden", !isAgencyBanking);

    if (!isAgencyBanking)
        return;

    const banks = getAgencyBanks();
    const total = banks.reduce((sum, bank) => sum + (Number(bank.balance) || 0), 0);
    totalElement.textContent = money(total);
    container.innerHTML = "";

    if (!banks.length) {
        container.innerHTML = `<p class="agency-bank-empty">No banks registered yet.</p>`;
        return;
    }

    banks.forEach(bank => {
        const card = document.createElement("article");
        card.className = "agency-bank-card";

        const image = document.createElement("img");
        image.className = "agency-bank-card-image";
        image.src = bank.image;
        image.alt = `${bank.name} profile`;

        const details = document.createElement("div");
        details.className = "agency-bank-card-details";

        const name = document.createElement("h3");
        name.textContent = bank.name;

        const label = document.createElement("span");
        label.textContent = "Bank balance";

        const balance = document.createElement("strong");
        balance.textContent = money(bank.balance);

        details.append(name, label, balance);
        card.append(image, details);
        container.appendChild(card);
    });
}


function renderAgencyBanks() {

    if (!currentUser || currentUser.role !== "AGENCY BANKING")
        return;

    const table = document.getElementById("agencyBankTable");
    if (!table)
        return;

    const banks = getAgencyBanks();
    table.innerHTML = "";

    if (!banks.length) {
        table.innerHTML = `<tr><td colspan="4">No banks registered yet.</td></tr>`;
        renderAgencyBankDashboard();
        return;
    }

    banks.forEach(bank => {
        const row = document.createElement("tr");
        const bankCell = document.createElement("td");
        const bankIdentity = document.createElement("div");
        bankIdentity.className = "agency-bank-table-identity";
        const image = document.createElement("img");
        image.src = bank.image;
        image.alt = "";
        const name = document.createElement("strong");
        name.textContent = bank.name;
        bankIdentity.append(image, name);
        bankCell.appendChild(bankIdentity);

        const balanceCell = document.createElement("td");
        balanceCell.textContent = money(bank.balance);

        const updatedCell = document.createElement("td");
        updatedCell.textContent = bank.updatedAt || bank.registeredAt || "-";

        const actionCell = document.createElement("td");
        const updateButton = document.createElement("button");
        updateButton.type = "button";
        updateButton.className = "action-button edit";
        updateButton.textContent = "Update Balance";
        updateButton.addEventListener("click", () => updateAgencyBankBalance(bank.id));
        actionCell.appendChild(updateButton);

        row.append(bankCell, balanceCell, updatedCell, actionCell);
        table.appendChild(row);
    });

    renderAgencyBankDashboard();
}


async function updateAgencyBankBalance(bankId) {

    if (!currentUser || currentUser.role !== "AGENCY BANKING")
        return;

    const bank = getAgencyBanks().find(item => item.id === bankId);
    if (!bank)
        return;

    const result = await formDialog({
        title: `Update balance: ${bank.name}`,
        fields: [{ name: "balance", label: "Current balance (RWF)", type: "number", inputMode: "decimal", min: 0, step: "any", value: String(bank.balance) }],
        confirmLabel: "Save balance",
        validate: values => {
            const amount = Number(values.balance);
            return values.balance === "" || !Number.isFinite(amount) || amount < 0
                ? "Enter a valid bank balance of zero or more."
                : null;
        }
    });
    if (!result)
        return;

    const balance = Number(result.balance);

    bank.balance = balance;
    bank.updatedAt = new Date().toLocaleString();
    saveAllData();
    renderAgencyBanks();
}


document.getElementById("agencyBankImage").addEventListener("change", function () {
    const preview = document.getElementById("agencyBankImagePreview");
    const file = this.files[0];

    if (!file) {
        preview.removeAttribute("src");
        preview.classList.add("hidden");
        return;
    }

    if (!file.type.startsWith("image/") || file.size > 1024 * 1024) {
        showToast("Choose a bank image no larger than 1 MB.", "error");
        this.value = "";
        preview.removeAttribute("src");
        preview.classList.add("hidden");
        return;
    }

    preview.src = URL.createObjectURL(file);
    preview.classList.remove("hidden");
});


document.getElementById("agencyBankForm").addEventListener("submit", function (event) {
    event.preventDefault();

    if (!currentUser || currentUser.role !== "AGENCY BANKING")
        return;

    const name = document.getElementById("agencyBankName").value.trim();
    const file = document.getElementById("agencyBankImage").files[0];
    const balance = Number(document.getElementById("agencyBankBalance").value);

    if (!name || !file || !file.type.startsWith("image/") || file.size > 1024 * 1024 || !Number.isFinite(balance) || balance < 0) {
        showToast("Enter a bank name, a valid bank image, and a balance of zero or more.", "error");
        return;
    }

    if (getAgencyBanks().some(bank => bank.name.toLowerCase() === name.toLowerCase())) {
        showToast("A bank with this name is already registered.", "error");
        return;
    }

    const reader = new FileReader();
    reader.onload = () => {
        getAgencyBanks().push({
            id: Date.now() + Math.random(),
            name,
            image: reader.result,
            balance,
            registeredAt: new Date().toLocaleString()
        });

        logActivity("AGENCY_BANK_REGISTERED", `${currentUser.name} registered ${name} with a balance of ${money(balance)}.`);
        saveAllData();
        this.reset();
        const preview = document.getElementById("agencyBankImagePreview");
        preview.removeAttribute("src");
        preview.classList.add("hidden");
        renderAgencyBanks();
    };
    reader.readAsDataURL(file);
});


const agencyBankTransactionNames = [
    "IREMBO PAID BY MOMO",
    "IREMBO PAID BY BK",
    "IREMBO UNPAID SERVICE",
    "WASAC",
    "REG (UMURIRO)",
    'EQUITY "KAGASUNZU"',
    "UMWARIMU SACCO",
    'BK "KAMUHOZA"',
    "RENT HOUSE",
    "ETAX",
    "PUSH AIRTEL",
    "PUSH MOMO"
];

const agencyServiceTransactionNames = [
    "LAND DOCUMENT",
    "PRINTING",
    "SCANNING",
    "MBAZA",
    "PHOTO PASSPORT",
    'PHOTO COPIER A "AIRTEL"',
    'PHOTO COPIER B "YACU"',
    "NESA RESULT",
    "MITUEL DOCUMENT",
    "MIRUEL CHECKING"
];


function renderAgencyReportTransactionGroups() {

    const container = document.getElementById("agencyReportTransactionGroups");
    if (!container)
        return;

    container.innerHTML = "";

    [
        ["BANK", "Bank Transactions", agencyBankTransactionNames],
        ["SERVICE", "Service Transactions", agencyServiceTransactionNames]
    ].forEach(([category, title, names]) => {
        const section = document.createElement("section");
        section.className = "agency-report-group table-box";

        const heading = document.createElement("h3");
        heading.textContent = title;
        section.appendChild(heading);

        const table = document.createElement("table");
        table.innerHTML = "<thead><tr><th>Transaction</th><th>Number</th><th>Amount (RWF)</th></tr></thead>";
        const body = document.createElement("tbody");

        names.forEach(name => {
            const row = document.createElement("tr");
            row.className = "agency-report-row";
            row.dataset.category = category;
            row.dataset.description = name;

            const label = document.createElement("td");
            label.textContent = name;
            row.appendChild(label);

            ["count", "amount"].forEach(field => {
                const cell = document.createElement("td");
                const input = document.createElement("input");
                input.type = "number";
                input.min = "0";
                input.step = field === "count" ? "1" : "any";
                input.placeholder = "0";
                input.setAttribute("aria-label", `${name} ${field === "count" ? "number of transactions" : "amount in RWF"}`);
                input.dataset.field = field;
                input.addEventListener("input", updateAgencyReportTotals);
                cell.appendChild(input);
                row.appendChild(cell);
            });

            body.appendChild(row);
        });

        table.appendChild(body);
        section.appendChild(table);
        container.appendChild(section);
    });
}


function updateAgencyReportTotals() {

    const totals = { BANK: 0, SERVICE: 0 };
    document.querySelectorAll("#agencyReportTransactionGroups .agency-report-row").forEach(row => {
        const amount = Number(row.querySelector('[data-field="amount"]').value || 0);
        if (Number.isFinite(amount))
            totals[row.dataset.category] += amount;
    });

    document.getElementById("agencyBankTransactionTotal").textContent = money(totals.BANK);
    document.getElementById("agencyServiceTransactionTotal").textContent = money(totals.SERVICE);
    document.getElementById("agencyDailyIncomeTotal").textContent = money(totals.BANK + totals.SERVICE);
}


function loadAgencyBankDailyReportPage() {

    if (!currentUser || currentUser.role !== "AGENCY BANKING")
        return;

    const dateInput = document.getElementById("agencyReportDate");
    if (!dateInput.value)
        dateInput.value = todayKey();

    renderAgencyReportTransactionGroups();

    const loadSelectedDate = () => {
        const report = businessReports.find(item =>
            item.accountRole === currentUser.role &&
            item.submittedByUsername === currentUser.username &&
            item.reportDate === dateInput.value
        );

        document.getElementById("agencyReportNotes").value = report?.recordType === "LPBG_AGENCY_DAILY" ? report.notes || "" : "";
        document.querySelectorAll("#agencyReportTransactionGroups .agency-report-row").forEach(row => {
            const saved = (report?.recordType === "LPBG_AGENCY_DAILY" ? report.transactions : [])
                ?.find(item => item.category === row.dataset.category && item.transactionName === row.dataset.description);
            row.querySelector('[data-field="count"]').value = saved?.count ?? "";
            row.querySelector('[data-field="amount"]').value = saved?.amount ?? "";
        });

        updateAgencyReportTotals();
    };

    dateInput.onchange = loadSelectedDate;
    loadSelectedDate();
    renderMyAgencyBankDailyReports();
}


function renderMyAgencyBankDailyReports() {

    if (!currentUser || currentUser.role !== "AGENCY BANKING")
        return;

    const table = document.getElementById("agencyBankDailyReportsTable");
    const reports = businessReports.filter(report =>
        report.recordType === "LPBG_AGENCY_DAILY" &&
        report.accountRole === currentUser.role &&
        report.submittedByUsername === currentUser.username
    );

    table.innerHTML = reports.length
        ? reports.slice().sort((a, b) => b.reportDate.localeCompare(a.reportDate)).map(report => {
            const bankTotal = report.transactions
                .filter(item => item.category === "BANK")
                .reduce((sum, item) => sum + Number(item.amount || 0), 0);
            const serviceTotal = report.transactions
                .filter(item => item.category === "SERVICE")
                .reduce((sum, item) => sum + Number(item.amount || 0), 0);
            return `<tr><td>${safe(report.reportDate)}</td><td>${money(bankTotal)}</td><td>${money(serviceTotal)}</td><td>${money(report.totalReceived)}</td><td>${safe(report.submittedAt)}</td></tr>`;
        }).join("")
        : "<tr><td colspan=\"5\">No daily records submitted yet.</td></tr>";
}


document.getElementById("agencyBankDailyReportForm").addEventListener("submit", function (event) {
    event.preventDefault();

    if (!currentUser || currentUser.role !== "AGENCY BANKING")
        return;

    const reportDate = document.getElementById("agencyReportDate").value;
    const notes = document.getElementById("agencyReportNotes").value.trim();
    const transactions = [];

    for (const row of document.querySelectorAll("#agencyReportTransactionGroups .agency-report-row")) {
        const countValue = row.querySelector('[data-field="count"]').value.trim();
        const amountValue = row.querySelector('[data-field="amount"]').value.trim();
        const count = countValue ? Number(countValue) : 0;
        const amount = amountValue ? Number(amountValue) : 0;

        if (!Number.isInteger(count) || count < 0 || !Number.isFinite(amount) || amount < 0) {
            showToast(`Enter a whole transaction count and a valid amount for ${row.dataset.description}.`, "error");
            return;
        }

        if (count || amount) {
            transactions.push({
                type: "INCOME",
                category: row.dataset.category,
                transactionName: row.dataset.description,
                description: `${row.dataset.category === "BANK" ? "Bank" : "Service"}: ${row.dataset.description} (${count} transactions)`,
                count,
                amount
            });
        }
    }

    const totalReceived = transactions.reduce((sum, item) => sum + item.amount, 0);
    const report = {
        id: Date.now() + Math.random(),
        recordType: "LPBG_AGENCY_DAILY",
        accountRole: currentUser.role,
        submittedBy: currentUser.name,
        submittedByUsername: currentUser.username,
        reportDate,
        submittedAt: new Date().toLocaleString(),
        openingBalance: null,
        closingBalance: null,
        totalReceived,
        totalExpenses: 0,
        notes,
        transactions
    };

    const existingIndex = businessReports.findIndex(item =>
        item.accountRole === currentUser.role &&
        item.submittedByUsername === currentUser.username &&
        item.reportDate === reportDate
    );
    const isUpdate = existingIndex >= 0;

    if (isUpdate) {
        report.id = businessReports[existingIndex].id;
        businessReports[existingIndex] = report;
    } else {
        businessReports.push(report);
    }

    logActivity(
        isUpdate ? "BUSINESS_REPORT_UPDATED" : "BUSINESS_REPORT_SUBMITTED",
        `${currentUser.name} ${isUpdate ? "updated" : "submitted"} the Agency Banking LPBG daily record for ${reportDate}.`
    );
    saveAllData();
    renderMyAgencyBankDailyReports();
    document.querySelectorAll("#agencyReportTransactionGroups .business-report-line input, #agencyReportTransactionGroups .agency-report-row input")
        .forEach(input => input.value = "0");
    document.getElementById("agencyReportNotes").value = "";
    updateAgencyReportTotals();
    showToast(isUpdate ? "Daily LPBG record updated and sent to the Business Owner." : "Daily LPBG record sent to the Business Owner.", "success");
});


function loadBusinessDailyReportPage() {

    const title = document.getElementById("businessReportPageTitle");
    if (title)
        title.textContent = currentUser?.role === "AGENCY BANKING" ? "Daily Income & Expenses" : "Daily Business Report";

    const submitButton = document.getElementById("businessReportSubmitButton");
    if (submitButton)
        submitButton.textContent = "Send Information to Business Owner";

    const dateInput = document.getElementById("businessReportDate");
    if (dateInput && !dateInput.value)
        dateInput.value = todayKey();

    const entries = document.getElementById("businessReportEntries");
    if (entries && !entries.querySelector(".business-report-line"))
        addBusinessReportLine();

    renderMyBusinessReports();
}


function addBusinessReportLine() {

    const container = document.getElementById("businessReportEntries");
    if (!container)
        return;

    const row = document.createElement("div");
    row.className = "business-report-line";

    const type = document.createElement("select");
    type.setAttribute("aria-label", "Transaction type");
    [
        ["INCOME", "Money received"],
        ["EXPENSE", "Expense"]
    ].forEach(([value, label]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        type.appendChild(option);
    });

    const description = document.createElement("input");
    description.type = "text";
    description.placeholder = "Transaction details / reference";
    description.setAttribute("aria-label", "Transaction details or reference");

    const amount = document.createElement("input");
    amount.type = "number";
    amount.min = "0.01";
    amount.step = "any";
    amount.placeholder = "Amount (RWF)";
    amount.setAttribute("aria-label", "Transaction amount in RWF");

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "action-button remove";
    remove.textContent = "Remove";
    remove.addEventListener("click", () => {
        row.remove();
        if (!container.querySelector(".business-report-line"))
            addBusinessReportLine();
    });

    row.append(type, description, amount, remove);
    container.appendChild(row);
}


function renderMyBusinessReports() {

    if (!currentUser || !managedBusinessAccountRoles.includes(currentUser.role))
        return;

    const table = document.getElementById("myBusinessReportsTable");
    const reports = businessReports.filter(report => report.submittedByUsername === currentUser.username);

    table.innerHTML = reports.length
        ? reports.slice().reverse().map(report => `
            <tr>
                <td>${safe(report.reportDate)}</td>
                <td>${money(report.totalReceived)}</td>
                <td>${money(report.totalExpenses)}</td>
                <td>${safe(report.submittedAt)}</td>
            </tr>
        `).join("")
        : `<tr><td colspan="4">No reports submitted yet.</td></tr>`;
}


document.getElementById("businessReportForm").addEventListener("submit", function (event) {
    event.preventDefault();

    if (!currentUser || !managedBusinessAccountRoles.includes(currentUser.role))
        return;

    const reportDate = document.getElementById("businessReportDate").value;
    const openingBalance = Number(document.getElementById("businessReportOpening").value);
    const closingBalance = Number(document.getElementById("businessReportClosing").value);
    const notes = document.getElementById("businessReportNotes").value.trim();
    const transactions = [];

    if (!reportDate || !Number.isFinite(openingBalance) || openingBalance < 0 || !Number.isFinite(closingBalance) || closingBalance < 0) {
        showToast("Enter a report date and valid opening and closing balances.", "error");
        return;
    }

    for (const row of document.querySelectorAll("#businessReportEntries .business-report-line")) {
        const type = row.querySelector("select").value;
        const description = row.querySelector('input[type="text"]').value.trim();
        const amountValue = row.querySelector('input[type="number"]').value;

        if (!description && !amountValue)
            continue;

        const amount = Number(amountValue);
        if (!description || !Number.isFinite(amount) || amount <= 0) {
            showToast("Complete each transaction with details and an amount greater than zero, or remove the empty row.", "error");
            return;
        }

        transactions.push({ type, description, amount });
    }

    if (!transactions.length && !notes) {
        showToast("Add at least one transaction or a note before submitting the report.", "error");
        return;
    }

    const totalReceived = transactions
        .filter(transaction => transaction.type === "INCOME")
        .reduce((total, transaction) => total + transaction.amount, 0);
    const totalExpenses = transactions
        .filter(transaction => transaction.type === "EXPENSE")
        .reduce((total, transaction) => total + transaction.amount, 0);
    const report = {
        id: Date.now() + Math.random(),
        accountRole: currentUser.role,
        submittedBy: currentUser.name,
        submittedByUsername: currentUser.username,
        reportDate,
        submittedAt: new Date().toLocaleString(),
        openingBalance,
        closingBalance,
        totalReceived,
        totalExpenses,
        notes,
        transactions
    };

    const existingReportIndex = businessReports.findIndex(existing =>
        existing.submittedByUsername === currentUser.username && existing.reportDate === reportDate
    );
    const isUpdate = existingReportIndex >= 0;

    if (isUpdate) {
        report.id = businessReports[existingReportIndex].id;
        businessReports[existingReportIndex] = report;
    } else {
        businessReports.push(report);
    }

    logActivity(
        isUpdate ? "BUSINESS_REPORT_UPDATED" : "BUSINESS_REPORT_SUBMITTED",
        `${currentUser.name} ${isUpdate ? "updated" : "submitted"} a daily business report for ${reportDate}.`
    );
    saveAllData();
    this.reset();
    document.getElementById("businessReportDate").value = todayKey();
    document.getElementById("businessReportEntries").innerHTML = "";
    addBusinessReportLine();
    renderMyBusinessReports();
    showToast(isUpdate ? "Daily report updated and sent to the Business Owner." : "Daily report sent to the Business Owner.", "success");
});


function renderDailyActivities() {

    if (!ensureReportDateFilter("activityDates", renderDailyActivities, true))
        return;

    const { days, error } = readReportDateFilter("activityDates");
    const daySet = new Set(days || []);
    const emptyText = what => error || `No ${what} for the selected dates.`;

    const daySales = sales
        .filter(sale => daySet.has(saleDayKey(sale)))
        .slice()
        .reverse();
    const dayRequests = stockRequests
        .filter(request => daySet.has(request.dateKey || ""))
        .slice()
        .reverse();
    const dayLog = activityLog
        .filter(entry => daySet.has(entry.dateKey))
        .slice()
        .reverse();

    // Per-day figures for the breakdown, and the combined set of active staff.
    const perDay = new Map((days || []).map(day => [day, { sales: 0, amount: 0, requests: 0, staff: new Set() }]));
    const activeStaff = new Set();
    const addStaff = (day, name) => {
        if (!name || name === "System")
            return;
        activeStaff.add(name);
        perDay.get(day)?.staff.add(name);
    };
    daySales.forEach(sale => {
        const day = saleDayKey(sale);
        const entry = perDay.get(day);
        entry.sales += 1;
        entry.amount += Number(sale.total || 0);
        addStaff(day, sale.cashier || sale.cashierUsername);
    });
    dayRequests.forEach(request => {
        perDay.get(request.dateKey).requests += 1;
        addStaff(request.dateKey, request.requestedBy || request.requestedByUsername);
    });
    dayLog.forEach(entry => addStaff(entry.dateKey, entry.by));

    document.getElementById("activitySalesCount").textContent = daySales.length;
    document.getElementById("activityRequestCount").textContent = dayRequests.length;
    document.getElementById("activitySalesAmount").textContent = money(
        daySales.reduce((total, sale) => total + Number(sale.total || 0), 0)
    );
    document.getElementById("activityUserCount").textContent = activeStaff.size;

    renderDayBreakdown(
        "activityDailyBreakdown",
        [...perDay.entries()].map(([day, entry]) => ({
            date: day,
            cells: [entry.sales, money(entry.amount), entry.requests, entry.staff.size]
        })),
        [
            daySales.length,
            money(daySales.reduce((total, sale) => total + Number(sale.total || 0), 0)),
            dayRequests.length,
            activeStaff.size
        ],
        emptyText("activity")
    );

    const requestsTable = document.getElementById("dailyRequestsTable");
    requestsTable.innerHTML = dayRequests.length
        ? dayRequests.map(request => `
            <tr>
                <td>${safe(request.dateTime || "-")}</td>
                <td>${safe(request.requestedBy || "-")}</td>
                <td>${safe(request.productName || "-")}</td>
                <td>${Number(request.quantity) || 0}</td>
                <td>${money(request.totalAmount || 0)}</td>
                <td><span class="status ${safe(String(request.status || "PENDING").toLowerCase())}">${safe(request.status || "PENDING")}</span></td>
                <td>${safe(request.approvedBy || "-")}</td>
            </tr>
        `).join("")
        : `<tr><td colspan="7" class="activity-empty">${safe(emptyText("stock requests"))}</td></tr>`;

    const salesTable = document.getElementById("dailySalesTable");
    salesTable.innerHTML = daySales.length
        ? daySales.map(sale => `
            <tr>
                <td>${safe(sale.date || "-")}</td>
                <td>${safe(sale.cashier || "-")}</td>
                <td>${(sale.items || []).map(item => `${safe(item.name)} × ${Number(item.quantity) || 0}`).join(", ") || "-"}</td>
                <td>${money(sale.total || 0)}</td>
                <td>${money(sale.paid || 0)}</td>
                <td>${money(sale.change || 0)}</td>
            </tr>
        `).join("")
        : `<tr><td colspan="6" class="activity-empty">${safe(emptyText("sales"))}</td></tr>`;

    const activitiesTable = document.getElementById("dailyActivitiesTable");
    activitiesTable.innerHTML = dayLog.length
        ? dayLog.map(entry => `
            <tr>
                <td>${safe(entry.dateTime || "-")}</td>
                <td>${safe(entry.by || "System")}</td>
                <td>${safe(getRoleName(entry.role || "System"))}</td>
                <td>${safe(String(entry.type || "ACTIVITY").replace(/_/g, " "))}</td>
                <td>${safe(entry.description || "-")}</td>
            </tr>
        `).join("")
        : `<tr><td colspan="5" class="activity-empty">${safe(emptyText("staff activity"))}</td></tr>`;

}


/* =========================================================
   AUTO LOGIN
========================================================= */

window.addEventListener(
    "DOMContentLoaded",
    async function () {
        try {
            const session = await window.backendRequest("auth/me");
            window.appConfig = session.config || window.appConfig;
            currentUser = session.user || null;
            if (currentUser && currentUser.twoFactorSetupRequired) {
                openSecurityModal({ required: true });
            } else if (currentUser) {
                const state = await window.backendRequest("state");
                window.backendHydrateApp(state);
                localStorage.setItem("bar_current_user", JSON.stringify(currentUser));
                localStorage.setItem(SESSION_LAST_ACTIVITY_KEY, String(Date.now()));
                startApplication();
            } else {
                localStorage.removeItem("bar_current_user");
                localStorage.removeItem(SESSION_LAST_ACTIVITY_KEY);
            }
        } catch (error) {
            console.error("Could not initialize the backend:", error);
            showToast(`The application could not connect to its backend. ${error.message}`, "error");
        }

        updateBusinessDisplay();
    }
);


// Inactivity logout timeout comes from the server: always 2 minutes.
// A warning appears 30 seconds before. Activity is reported to the server at most every
// 10 seconds; the server allows a short grace period for that, so it never signs the user
// out before this timer does.
let INACTIVITY_TIMEOUT = 2 * 60 * 1000;
let SESSION_WARNING_DURATION = 30 * 1000;
const SESSION_HEARTBEAT_INTERVAL = 10 * 1000;

function applySessionConfig() {
    const seconds = Number(window.appConfig?.sessionIdleSeconds) || 120;
    INACTIVITY_TIMEOUT = Math.max(60, seconds) * 1000;
    SESSION_WARNING_DURATION = Math.min(30 * 1000, Math.floor(INACTIVITY_TIMEOUT / 2));
}
const SESSION_LAST_ACTIVITY_KEY = "bar_session_last_activity";
let inactivityTimer;
let sessionWarningTimer;
let sessionCountdownInterval;
let lastActivityStorageWrite = 0;
let lastServerActivity = 0;

function hideSessionExpiryWarning() {

    clearTimeout(sessionWarningTimer);
    clearInterval(sessionCountdownInterval);
    document.getElementById("sessionExpiryWarning")?.remove();

}


function showSessionExpiryWarning() {

    const warning = document.createElement("div");
    warning.id = "sessionExpiryWarning";
    warning.className = "session-expiry-warning";
    warning.setAttribute("role", "alert");

    const message = document.createElement("p");
    const countdown = document.createElement("strong");
    countdown.setAttribute("aria-live", "off");
    message.append("You will be signed out due to inactivity in ");
    message.appendChild(countdown);
    message.append(".");

    const staySignedInButton = document.createElement("button");
    staySignedInButton.type = "button";
    staySignedInButton.textContent = "Stay signed in";
    staySignedInButton.addEventListener("click", resetInactivityTimer);

    warning.append(message, staySignedInButton);
    document.body.appendChild(warning);

    const deadline = Date.now() + SESSION_WARNING_DURATION;
    const updateCountdown = () => {
        const remainingSeconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        const minutes = Math.floor(remainingSeconds / 60);
        const seconds = String(remainingSeconds % 60).padStart(2, "0");
        countdown.textContent = `${minutes}:${seconds}`;
    };

    updateCountdown();
    sessionCountdownInterval = setInterval(updateCountdown, 1000);

}


function resetInactivityTimer() {

    if (!currentUser)
        return;

    clearTimeout(inactivityTimer);
    hideSessionExpiryWarning();

    const now = Date.now();
    if (now - lastActivityStorageWrite >= SESSION_HEARTBEAT_INTERVAL) {
        localStorage.setItem(SESSION_LAST_ACTIVITY_KEY, String(now));
        lastActivityStorageWrite = now;
    }

    if (now - lastServerActivity >= SESSION_HEARTBEAT_INTERVAL) {
        lastServerActivity = now;
        window.backendRequest("auth/heartbeat", {
            method: "POST",
            body: {}
        }).catch(error => {
            console.error("Could not refresh the server session:", error);
            if (error.status === 401) {
                showToast("Your server session expired. Please sign in again.", "warning");
                setTimeout(() => location.reload(), 2500);
            }
        });
    }

    inactivityTimer = setTimeout(() => {
        expireInactiveSession();
    }, INACTIVITY_TIMEOUT);

    sessionWarningTimer = setTimeout(
        showSessionExpiryWarning,
        INACTIVITY_TIMEOUT - SESSION_WARNING_DURATION
    );
}


function expireInactiveSession() {

    if (!currentUser)
        return;

    const lastActivity = Number(localStorage.getItem(SESSION_LAST_ACTIVITY_KEY));
    if (lastActivity && Date.now() - lastActivity < INACTIVITY_TIMEOUT) {
        resetInactivityTimer();
        return;
    }

    logout();
}


let signedOutOnLeave = false;

function endSessionOnLeave() {

    if (!currentUser)
        return;

    currentUser = null;
    signedOutOnLeave = true;
    clearTimeout(inactivityTimer);
    hideSessionExpiryWarning();
    window.backendLeaveSession();
}


function setupInactivityTimeout() {

    if (!currentUser)
        return;

    applySessionConfig();

    window.addEventListener("mousemove", resetInactivityTimer);
    window.addEventListener("keydown", resetInactivityTimer);
    window.addEventListener("click", resetInactivityTimer);
    window.addEventListener("touchstart", resetInactivityTimer);
    window.addEventListener("scroll", resetInactivityTimer, { passive: true });

    // Leaving the app (switching tab or app, minimizing, closing) signs out.
    // A refresh is not leaving: the new page reconnects before the server ends the session.
    document.addEventListener("visibilitychange", () => {
        if (document.hidden)
            endSessionOnLeave();
        else if (signedOutOnLeave)
            logout();
        else
            expireInactiveSession();
    });
    window.addEventListener("pagehide", endSessionOnLeave);

    window.addEventListener("focus", expireInactiveSession);

    localStorage.setItem(SESSION_LAST_ACTIVITY_KEY, String(Date.now()));
    lastActivityStorageWrite = Date.now();
    resetInactivityTimer();
}

(function () {
    const apiUrl = "/api";
    let csrfToken = "";
    let saveQueue = Promise.resolve();
    let stateVersions = {};

    localStorage.removeItem("bar_current_user");

    async function request(action, options = {}) {
        const headers = { Accept: "application/json" };
        const fetchOptions = {
            method: options.method || "GET",
            credentials: "same-origin",
            headers
        };

        if (options.body !== undefined) {
            headers["Content-Type"] = "application/json";
            fetchOptions.body = JSON.stringify(options.body);
        }

        if (options.method && options.method !== "GET" && csrfToken)
            headers["X-CSRF-Token"] = csrfToken;

        let response;
        try {
            response = await fetch(`${apiUrl}?action=${encodeURIComponent(action)}`, fetchOptions);
        } catch (error) {
            throw new Error("Cannot connect to the server. Check the server and database configuration.");
        }

        let result;
        let responseText = "";
        try {
            responseText = await response.text();
            result = JSON.parse(responseText);
        } catch (error) {
            const preview = responseText.trim().slice(0, 300);
            const detail = preview ? ` Response: ${preview}` : "";
            throw new Error(
                `The server returned an invalid response (${response.status}).${detail}`
            );
        }

        if (response.status === 419 && !options.retried && action !== "auth/me") {
            // The security token expired (for example after a session timeout): fetch a fresh one and retry once.
            await request("auth/me");
            return request(action, Object.assign({}, options, { retried: true }));
        }

        if (!response.ok) {
            const error = new Error(result.error || `Backend request failed (${response.status}).`);
            error.status = response.status;
            throw error;
        }

        if (result.csrf)
            csrfToken = result.csrf;
        if (result.config)
            window.appConfig = result.config;

        return result;
    }

    function hydrateApp(payload) {
        stateVersions = payload.versions || {};
        workers = payload.users || [];
        products = payload.state.bar_products || [];
        cashierInventories = payload.state.bar_cashier_inventories || {};
        jibuStartupMaterials = payload.state.bar_jibu_startup_materials || {};
        businessCapitalAllocations = payload.state.bar_business_capital_allocations || {};
        startupCapitalEvaluations = payload.state.bar_startup_capital_evaluations || {};
        businessReports = payload.state.bar_business_reports || [];
        agencyBanks = payload.state.bar_agency_banks || {};
        sales = payload.state.bar_sales || [];
        purchaseOrders = payload.state.bar_purchase_orders || [];
        business = payload.state.bar_business || {
            name: "MY BAR",
            location: "Kigali, Rwanda",
            phone: "",
            logo: ""
        };
        stockRequests = payload.state.bar_stock_requests || [];
        activityLog = payload.state.bar_activity_log || [];
        pendingUserApprovals = [];
        stockProfitReports = payload.state.bar_stock_profit_reports || [];
        loginSecurity = {};
        defaultUsers.splice(0, defaultUsers.length);

        localStorage.setItem("bar_workers", JSON.stringify(workers));
        localStorage.removeItem("bar_default_users");
        localStorage.removeItem("bar_current_user");
        localStorage.removeItem("bar_pending_user_approvals");
    }

    const writableKeysByRole = {
        IT: [
            "bar_products", "bar_cashier_inventories", "bar_jibu_startup_materials",
            "bar_business_capital_allocations", "bar_startup_capital_evaluations",
            "bar_business_reports", "bar_agency_banks", "bar_sales",
            "bar_purchase_orders", "bar_business", "bar_stock_requests",
            "bar_activity_log", "bar_stock_profit_reports"
        ],
        OWNER: [
            "bar_products", "bar_cashier_inventories",
            "bar_business_capital_allocations", "bar_stock_requests", "bar_activity_log"
        ],
        STOCK: [
            "bar_products", "bar_cashier_inventories", "bar_jibu_startup_materials",
            "bar_startup_capital_evaluations", "bar_stock_requests",
            "bar_activity_log", "bar_stock_profit_reports"
        ],
        CASHIER: [
            "bar_products", "bar_cashier_inventories", "bar_startup_capital_evaluations",
            "bar_business_reports", "bar_sales", "bar_purchase_orders",
            "bar_stock_requests", "bar_activity_log"
        ],
        JIBU: [
            "bar_products", "bar_cashier_inventories", "bar_jibu_startup_materials",
            "bar_startup_capital_evaluations", "bar_business_reports",
            "bar_sales", "bar_stock_requests", "bar_activity_log"
        ],
        WAITER: ["bar_purchase_orders", "bar_activity_log"],
        "AGENCY BANKING": [
            "bar_startup_capital_evaluations", "bar_business_reports",
            "bar_agency_banks", "bar_cashier_inventories",
            "bar_stock_requests", "bar_activity_log"
        ],
        "MTN EXPRESS SHOP": [
            "bar_cashier_inventories", "bar_startup_capital_evaluations",
            "bar_business_reports", "bar_sales", "bar_stock_requests",
            "bar_activity_log"
        ],
        "AIRTEL MONEY SHOP": [
            "bar_cashier_inventories", "bar_startup_capital_evaluations",
            "bar_business_reports", "bar_sales", "bar_stock_requests",
            "bar_activity_log"
        ]
    };

    window.backendRequest = request;
    // Tells the server the page went away, even while it is closing (keepalive outlives the page).
    // The server ends the session unless the page comes back within seconds (a refresh).
    // Waits for pending saves first so a quick switch away never loses a save.
    window.backendLeaveSession = function () {
        const send = () => fetch(`${apiUrl}?action=auth/leave`, {
            method: "POST",
            credentials: "same-origin",
            keepalive: true,
            headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
            body: "{}"
        }).catch(() => undefined);
        return saveQueue.catch(() => undefined).then(send);
    };
    window.backendHydrateApp = hydrateApp;
    window.backendSaveState = function (state) {
        // Signed out (for example on the sign-in screen): the server would refuse
        // the save, so skip it instead of showing a "could not be saved" error.
        if (!currentUser)
            return Promise.resolve({ ok: true, skipped: true });
        const writableKeys = writableKeysByRole[currentUser ? currentUser.role : ""] || [];
        const allowedState = Object.fromEntries(
            Object.entries(state).filter(([key]) => writableKeys.includes(key))
        );
        saveQueue = saveQueue
            .catch(() => undefined)
            .then(async () => {
                const result = await request("state", {
                    method: "PUT",
                    body: { state: allowedState, versions: stateVersions }
                });
                stateVersions = result.versions;
                return result;
            });
        return saveQueue;
    };
})();

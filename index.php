<?php
declare(strict_types=1);
require_once __DIR__ . '/backend/bootstrap.php';
sendSecurityHeaders();
header('Cache-Control: no-store');
?>
<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>LE PRINCE BUSINESS GROUP LTD</title>
    <link rel="stylesheet" href="bar.css">
</head>

<body>

    <!-- ================= LOGIN ================= -->

    <div id="loginPage" class="login-page">

        <div class="login-box">

            <div class="login-logo"></div>

            <h1>LE PRINCE BUSINESS GROUP LTD</h1>

            <p id="loginMessage" class="form-message error hidden" role="alert"></p>

            <form id="loginCredentialsStep" class="login-step" onsubmit="event.preventDefault(); login();" novalidate>
                <label class="visually-hidden" for="loginUsername">Username</label>
                <input type="text" id="loginUsername" placeholder="Username" autocomplete="username" required>

                <label class="visually-hidden" for="loginPassword">Password</label>
                <div class="password-field">
                    <input type="password" id="loginPassword" placeholder="Password" autocomplete="current-password" required>
                    <button type="button" class="password-toggle" data-password-toggle="loginPassword"
                        aria-controls="loginPassword" aria-pressed="false" aria-label="Show password">Show</button>
                </div>

                <button id="loginButton" type="submit">SIGN IN</button>

                <div class="login-links">
                    <button type="button" class="secondary-button" onclick="openRegistrationModal()">Sign Up</button>
                    <button type="button" class="secondary-button"
                        onclick="openForgotPasswordModal(document.getElementById('loginUsername').value.trim())">Forgot
                        Password</button>
                </div>
            </form>

            <form id="twoFactorStep" class="login-step hidden" onsubmit="verifyTwoFactorLogin(event)" novalidate>
                <h2 class="login-step-title">Two-step verification</h2>
                <p id="twoFactorHint" class="login-step-hint"></p>
                <label class="visually-hidden" for="twoFactorCode">Verification code</label>
                <input id="twoFactorCode" class="code-input" type="text" inputmode="numeric" pattern="[0-9]*"
                    maxlength="6" autocomplete="one-time-code" placeholder="••••••" required>
                <button id="twoFactorVerifyButton" type="submit">VERIFY</button>
                <div class="login-links">
                    <button type="button" class="secondary-button" onclick="cancelTwoFactorStep()">Back</button>
                    <button type="button" id="twoFactorResend" class="secondary-button" onclick="resendTwoFactorCode()">Send a new code</button>
                </div>
            </form>

            <div class="demo-login">
                <b>OUR VALUES</b><br>
                Collaboration
                Integrity
                Hard work
            </div>

        </div>

    </div>

    <div id="registrationModal" class="modal hidden">
        <div class="modal-content registration-modal-content">
            <div class="modal-header">
                <h2>Sign Up</h2>
                <button type="button" onclick="closeRegistrationModal()" aria-label="Close account request">×</button>
            </div>
            <p>Complete your profile information. IT will review your request, assign your role, and approve your account.</p>
            <form id="registrationForm">
                <label for="registrationName">Full Names *</label>
                <input id="registrationName" type="text" maxlength="160" required>

                <label for="registrationImage">Profile Photo *</label>
                <div class="profile-upload">
                    <img id="registrationImagePreview" src="assets/avatar-placeholder.svg" alt="Profile preview">
                    <input id="registrationImage" type="file" accept=".jpg,.jpeg,image/jpeg" required>
                    <small>Only JPG/JPEG images allowed. Maximum size: 1.2 MB.</small>
                </div>

                <div class="profile-field-grid">
                    <div>
                        <label for="registrationFatherName">Father's full name *</label>
                        <input id="registrationFatherName" type="text" required>
                    </div>
                    <div>
                        <label for="registrationFatherPhone">Father's phone number *</label>
                        <input id="registrationFatherPhone" type="tel" required>
                    </div>
                    <div>
                        <label for="registrationMotherName">Mother's full name *</label>
                        <input id="registrationMotherName" type="text" required>
                    </div>
                    <div>
                        <label for="registrationMotherPhone">Mother's phone number *</label>
                        <input id="registrationMotherPhone" type="tel" required>
                    </div>
                    <div>
                        <label for="registrationPhone">Applicant's phone number *</label>
                        <input id="registrationPhone" type="tel" required>
                    </div>
                    <div>
                        <label for="registrationEmail">Email address</label>
                        <input id="registrationEmail" type="email" maxlength="190" autocomplete="email" placeholder="Optional">
                    </div>
                    <div>
                        <label for="registrationGender">Gender *</label>
                        <select id="registrationGender" required>
                            <option value="">Select gender</option>
                            <option value="Female">Female</option>
                            <option value="Male">Male</option>
                            <option value="Other">Other</option>
                        </select>
                    </div>
                </div>

                <label>Address *</label>
                <div class="address-grid">
                    <input id="registrationProvince" type="text" placeholder="Province" required>
                    <input id="registrationDistrict" type="text" placeholder="District" required>
                    <input id="registrationSector" type="text" placeholder="Sector" required>
                    <input id="registrationCell" type="text" placeholder="Cell" required>
                    <input id="registrationVillage" type="text" placeholder="Village" required>
                </div>

                <label id="registrationNationalIdLabel" for="registrationNationalId">National ID PDF *</label>
                <div class="profile-upload">
                    <input id="registrationNationalId" type="file" accept=".pdf,application/pdf" required>
                    <small>Only PDF files are allowed. Maximum size: 1.5 MB.</small>
                </div>

                <label for="registrationUsername">Username *</label>
                <input id="registrationUsername" type="text" maxlength="120" autocomplete="username" required>

                <label for="registrationPassword">Password *</label>
                <div class="password-field">
                    <input id="registrationPassword" type="password" autocomplete="new-password" minlength="8" required>
                    <button type="button" class="password-toggle" data-password-toggle="registrationPassword"
                        aria-controls="registrationPassword" aria-pressed="false" aria-label="Show password">Show</button>
                </div>
                <small>Use 8 or more characters with uppercase and lowercase letters, a number, and a symbol.</small>

                <label for="registrationPasswordConfirm">Retype Password *</label>
                <div class="password-field">
                    <input id="registrationPasswordConfirm" type="password" autocomplete="new-password" minlength="8" required>
                    <button type="button" class="password-toggle" data-password-toggle="registrationPasswordConfirm"
                        aria-controls="registrationPasswordConfirm" aria-pressed="false"
                        aria-label="Show password">Show</button>
                </div>

                <button class="primary-button full" type="submit">SUBMIT SIGN-UP REQUEST</button>
            </form>
        </div>
    </div>

    <div id="forgotPasswordModal" class="modal hidden">
        <div class="modal-content auth-modal-content">
            <div class="modal-header">
                <h2>Forgot Password</h2>
                <button type="button" onclick="closeForgotPasswordModal()" aria-label="Close forgot password">×</button>
            </div>
            <p>Submit your username and the IT System Manager will review your request. Your password will not change until IT resets it.</p>
            <form id="forgotPasswordForm">
                <label for="forgotUsername">Username</label>
                <input id="forgotUsername" type="text" maxlength="120" autocomplete="username" required>
                <button class="primary-button full" type="submit">SEND RESET REQUEST</button>
            </form>
        </div>
    </div>

    <div id="pendingRegistrationDetailModal" class="modal hidden">
        <div class="modal-content worker-detail-modal">
            <div class="modal-header">
                <h2>Registration Request</h2>
                <button type="button" onclick="closePendingRegistrationDetails()"
                    aria-label="Close registration details">×</button>
            </div>
            <div id="pendingRegistrationDetailContent" class="worker-detail-content"></div>
        </div>
    </div>


    <!-- ================= MAIN APPLICATION ================= -->

    <div id="application" class="application hidden">
        <aside class="sidebar">
            <div class="brand">
                <div class="brand-logo"></div>
                <h2>LE PRINCE BUSINESS GROUP</h2>
            </div>

            <div class="sidebar-profile">
                <img id="sidebarProfileImage" class="hidden" alt="User profile">
                <h3 id="sidebarUserName"></h3>
                <span id="sidebarUserRole"></span>
            </div>

            <nav id="menu" aria-label="Main navigation"></nav>
            <button class="logout-button" type="button" onclick="logout()">LOG OUT</button>
        </aside>

        <main class="main-content">
            <header class="topbar">
                <div>
                    <h2 id="pageTitle">Dashboard</h2>
                    <p id="dateTime"></p>
                </div>
                <span id="topUsername" class="top-user"></span>
            </header>

            <section id="dashboardPage" class="page">
                <div class="welcome-box">
                    <h1 id="dashboardWelcomeText">Welcome</h1>
                </div>


                <div class="dashboard-cards">

                    <div class="dashboard-card" id="workerDashboardCard">

                        <div class="card-icon">
                            👥
                        </div>

                        <div>
                            <h3 id="workerCount">0</h3>
                            <p>Workers</p>
                        </div>

                    </div>


                    <div class="dashboard-card">

                        <div class="card-icon">

                        </div>

                        <div>
                            <h3 id="productCount">0</h3>
                            <p>Products</p>
                        </div>

                    </div>


                    <div class="dashboard-card">

                        <div class="card-icon">

                        </div>

                        <div>
                            <h3 id="salesAmount">0 RWF</h3>
                            <p id="salesAmountLabel">Total Sales</p>
                        </div>

                    </div>


                    <div class="dashboard-card">

                        <div class="card-icon">

                        </div>

                        <div>
                            <h3 id="outStockCount">0</h3>
                            <p>Out of Stock</p>
                        </div>

                    </div>

                </div>
                <section id="dashboardOutOfStock" class="dashboard-out-of-stock hidden"
                    aria-labelledby="dashboardOutOfStockTitle">
                    <div class="dashboard-out-of-stock-heading">
                        <div>
                            <h2 id="dashboardOutOfStockTitle">Out-of-Stock Products</h2>
                            <p>Products currently at zero stock.</p>
                        </div>
                        <strong id="dashboardOutOfStockCount">0 products</strong>
                    </div>
                    <div class="dashboard-out-of-stock-table-wrap">
                        <table class="dashboard-out-of-stock-table">
                            <thead>
                                <tr>
                                    <th>Product</th>
                                    <th>Category</th>
                                    <th>Unit Price</th>
                                    <th>Stock</th>
                                </tr>
                            </thead>
                            <tbody id="dashboardOutOfStockProducts"></tbody>
                        </table>
                    </div>
                    <p id="dashboardOutOfStockEmpty" class="dashboard-out-of-stock-empty hidden">
                        All products are currently in stock.
                    </p>
                </section>


                <section id="agencyBankDashboard" class="hidden" aria-labelledby="agencyBankDashboardTitle">
                    <div class="page-header">
                        <div>
                            <h2 id="agencyBankDashboardTitle">Bank Balances</h2>
                            <p>Balances recorded for your registered banks.</p>
                        </div>
                        <strong id="agencyBankTotalBalance">0 RWF</strong>
                    </div>
                    <div id="agencyBankDashboardCards" class="agency-bank-dashboard-cards"></div>
                </section>

                <div id="stockManagerDashboardCards" class="stock-manager-dashboard-cards hidden">
                    <button type="button" class="dashboard-card stock-manager-dashboard-card"
                        onclick="showStockDashboardDetails('added')">
                        <span class="card-icon">➕</span>
                        <span><strong id="stockAddedTodayCount">0</strong><span>Products Added Today</span></span>
                    </button>
                    <button type="button" class="dashboard-card stock-manager-dashboard-card"
                        onclick="showStockDashboardDetails('pending')">
                        <span class="card-icon">⏳</span>
                        <span><strong id="pendingRequestsCount">0</strong><span>Pending Requests</span></span>
                    </button>
                    <button type="button" class="dashboard-card stock-manager-dashboard-card"
                        onclick="showStockDashboardDetails('approved')">
                        <span class="card-icon">✓</span>
                        <span><strong id="approvedRequestsCount">0</strong><span>Approved by Me Today</span></span>
                    </button>
                    <div class="dashboard-card stock-manager-dashboard-card">
                        <span class="card-icon">💰</span>
                        <span><strong id="approvedRequestsAmount">0 RWF</strong><span>Approved Stock Value Today</span></span>
                    </div>
                </div>

                <section id="jibuDashboardStock" class="jibu-dashboard-stock hidden"
                    aria-labelledby="jibuDashboardStockTitle">
                    <div class="jibu-dashboard-heading">
                        <div>
                            <h2 id="jibuDashboardStockTitle">My Product Stock</h2>
                            <p>Available quantities in your JIBU inventory.</p>
                        </div>
                        <span id="jibuDashboardItemCount">0 products</span>
                    </div>
                    <div id="jibuDashboardProducts" class="jibu-dashboard-grid"></div>
                </section>

                <section id="ownerManagedAccounts" class="hidden" aria-labelledby="managedAccountsTitle">
                    <div class="page-header">
                        <div>
                            <h2 id="managedAccountsTitle">Managed Business Accounts</h2>
                            <p>Select an account to review its submitted reports by day.</p>
                        </div>
                        <button type="button" class="primary-button" onclick="openAllManagedAccountReports()">
                            View All Reports
                        </button>
                    </div>
                    <div class="dashboard-cards managed-account-cards">
                        <button type="button" class="dashboard-card stock-manager-dashboard-card"
                            onclick="openManagedAccountReports('AGENCY BANKING')">
                            <span class="card-icon">🏦</span>
                            <span><strong>AGENCY BANKING</strong><span>View daily reports</span></span>
                        </button>
                        <button type="button" class="dashboard-card stock-manager-dashboard-card"
                            onclick="openManagedAccountReports('MTN EXPRESS SHOP')">
                            <span class="card-icon">📱</span>
                            <span><strong>MTN EXPRESS SHOP</strong><span>View daily reports</span></span>
                        </button>
                        <button type="button" class="dashboard-card stock-manager-dashboard-card"
                            onclick="openManagedAccountReports('AIRTEL MONEY SHOP')">
                            <span class="card-icon">💳</span>
                            <span><strong>AIRTEL MONEY SHOP</strong><span>View daily reports</span></span>
                        </button>
                    </div>
                </section>

            </section>

            <section id="agencyBanksPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Bank Accounts</h2>
                        <p>Register a bank and keep its current balance visible on your dashboard.</p>
                    </div>
                </div>

                <div class="table-box">
                    <h3>Register Bank</h3>
                    <form id="agencyBankForm" class="agency-bank-form">
                        <label for="agencyBankName">Bank name *</label>
                        <input id="agencyBankName" type="text" required>

                        <label for="agencyBankImage">Bank profile image *</label>
                        <input id="agencyBankImage" type="file" accept="image/*" required>
                        <img id="agencyBankImagePreview" class="agency-bank-image-preview hidden"
                            alt="Bank image preview">

                        <label for="agencyBankBalance">Bank balance (RWF) *</label>
                        <input id="agencyBankBalance" type="number" min="0" step="any" value="0" required>

                        <button class="primary-button" type="submit">Register Bank</button>
                    </form>
                </div>

                <div class="table-box">
                    <h3>Registered Banks</h3>
                    <table>
                        <thead>
                            <tr>
                                <th>Bank</th>
                                <th>Current Balance</th>
                                <th>Last Updated</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="agencyBankTable"></tbody>
                    </table>
                </div>
            </section>


            <!-- ================= OWNER STOCK ================= -->

            <section id="ownerStockPage" class="page hidden">

                <div class="page-header">

                    <div>
                        <h2>Stock Table</h2>
                        <p>View all business products and stock status.</p>
                    </div>
                    <button type="button" class="primary-button" onclick="exportOwnerStockToExcel()">
                        Export to Excel
                    </button>
                </div>

                <div class="table-box inventory-table-box">

                    <div id="ownerStockAccountToolbar" class="owner-stock-account-toolbar">
                        <div class="owner-stock-selector-heading">
                            <span class="owner-stock-selector-icon" aria-hidden="true">📦</span>
                            <div>
                                <label for="ownerStockAccount">Stock account</label>
                                <small>Choose whose inventory to view</small>
                            </div>
                        </div>
                        <div class="owner-stock-selector-control">
                            <select id="ownerStockAccount" onchange="renderOwnerStock()">
                                <option value="__CENTRAL_STOCK__">STOCK MANAGER - Central Stock</option>
                            </select>
                            <span id="ownerStockSelectionLabel">Central inventory</span>
                        </div>
                        <span id="ownerStockCount" class="owner-stock-count" aria-live="polite"></span>
                    </div>

                    <table class="inventory-table">

                        <thead>

                            <tr>
                                <th>Product</th>
                                <th>Category</th>
                                <th>Price</th>
                                <th>Quantity</th>
                                <th>Status</th>
                            </tr>

                        </thead>

                        <tbody id="ownerStockTable"></tbody>

                    </table>

                </div>

            </section>

            <section id="ownerStockRequestsPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Stock Requests</h2>
                        <p>Review and approve stock requests from Agency Banking and Airtel Money Shop.</p>
                    </div>
                </div>
                <div class="table-box">
                    <table>
                        <thead>
                            <tr>
                                <th>Date / Time</th>
                                <th>Requested By</th>
                                <th>Product</th>
                                <th>Quantity</th>
                                <th>Total Amount</th>
                                <th>Status</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="ownerStockRequestsTable"></tbody>
                    </table>
                </div>
            </section>


            <!-- ================= WORKERS ================= -->

            <section id="workersPage" class="page hidden">

                <div class="page-header">

                    <div>
                        <h2>Business Workers</h2>
                        <p>
                            Add, remove and view worker information.
                        </p>
                    </div>

                    <button id="workerAddButton" class="primary-button" onclick="openWorkerModal()">
                        + Add Worker
                    </button>

                </div>


                <div id="workersGrid" class="workers-grid"></div>

            </section>

            <section id="managedAccountReportsPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2 id="managedAccountReportsTitle">Business Account Reports</h2>
                        <p>View and print submissions from one or all accounts. Leave the date blank to include every
                            report.</p>
                    </div>
                    <div class="activity-date-filter">
                        <label for="managedAccountReportDate">Report date</label>
                        <input type="date" id="managedAccountReportDate" onchange="renderManagedAccountReports()">
                    </div>
                    <button type="button" class="primary-button" onclick="printManagedAccountReports()">
                        Print Reports
                    </button>
                </div>

                <div class="dashboard-cards managed-report-summary">
                    <div class="dashboard-card">
                        <div>
                            <h3 id="managedReportCount">0</h3>
                            <p>Reports</p>
                        </div>
                    </div>
                    <div class="dashboard-card">
                        <div>
                            <h3 id="managedReportIncome">0 RWF</h3>
                            <p>Money Received</p>
                        </div>
                    </div>
                    <div class="dashboard-card">
                        <div>
                            <h3 id="managedReportExpenses">0 RWF</h3>
                            <p>Expenses</p>
                        </div>
                    </div>
                </div>

                <div class="table-box activity-panel">
                    <h3>Daily Submissions</h3>
                    <table>
                        <thead>
                            <tr>
                                <th>Business Account</th>
                                <th>Report Date</th>
                                <th>Submitted By</th>
                                <th>Submitted At</th>
                                <th>Opening Balance</th>
                                <th>Money Received</th>
                                <th>Expenses</th>
                                <th>Closing Balance</th>
                                <th>Transaction Details / Notes</th>
                            </tr>
                        </thead>
                        <tbody id="managedAccountReportsTable"></tbody>
                    </table>
                </div>
            </section>

            <section id="businessDailyReportPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2 id="businessReportPageTitle">Daily Business Report</h2>
                        <p>Record daily income, expenses, opening and closing balances, then send the report to the
                            Business Owner.</p>
                    </div>
                </div>

                <form id="businessReportForm">
                    <div class="table-box">
                        <div class="capital-extra-fields">
                            <label class="capital-cash-field" for="businessReportDate">Report date
                                <input id="businessReportDate" type="date" required>
                            </label>
                            <label class="capital-cash-field" for="businessReportOpening">Opening balance (RWF)
                                <input id="businessReportOpening" type="number" min="0" step="any" value="0" required>
                            </label>
                            <label class="capital-cash-field" for="businessReportClosing">Closing balance (RWF)
                                <input id="businessReportClosing" type="number" min="0" step="any" value="0" required>
                            </label>
                        </div>

                        <div class="activity-panel-heading">
                            <div>
                                <h3>Transactions</h3>
                                <p>Record money received and expenses for this report day.</p>
                            </div>
                            <button type="button" class="action-button" onclick="addBusinessReportLine()">+ Add
                                Transaction</button>
                        </div>
                        <div id="businessReportEntries" class="business-report-entries"></div>

                        <label for="businessReportNotes">Notes</label>
                        <textarea id="businessReportNotes" rows="3"
                            placeholder="Additional details for the Business Owner"></textarea>
                        <button id="businessReportSubmitButton" class="primary-button" type="submit">Send Information to
                            Business Owner</button>
                    </div>
                </form>

                <div class="table-box activity-panel">
                    <h3>My Submitted Reports</h3>
                    <table>
                        <thead>
                            <tr>
                                <th>Report Date</th>
                                <th>Money Received</th>
                                <th>Expenses</th>
                                <th>Submitted</th>
                            </tr>
                        </thead>
                        <tbody id="myBusinessReportsTable"></tbody>
                    </table>
                </div>
            </section>

            <section id="agencyBankDailyReportPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>LPBG Daily Income Record</h2>
                        <p>Enter the daily bank and service transactions, then submit the record to the Business Owner.
                        </p>
                    </div>
                </div>

                <form id="agencyBankDailyReportForm">
                    <div class="agency-report-meta table-box">
                        <label for="agencyReportDate">Report date
                            <input id="agencyReportDate" type="date" required>
                        </label>
                        <label for="agencyReportNotes">Daily notes
                            <input id="agencyReportNotes" type="text"
                                placeholder="Optional notes for the Business Owner">
                        </label>
                    </div>

                    <div id="agencyReportTransactionGroups" class="agency-report-grid"></div>

                    <div class="agency-report-total table-box">
                        <span>Bank transactions <strong id="agencyBankTransactionTotal">0 RWF</strong></span>
                        <span>Service transactions <strong id="agencyServiceTransactionTotal">0 RWF</strong></span>
                        <span>Daily income <strong id="agencyDailyIncomeTotal">0 RWF</strong></span>
                    </div>

                    <button class="primary-button" type="submit">Submit Daily Record to Business Owner</button>
                </form>

                <div class="table-box activity-panel">
                    <h3>My Daily Records</h3>
                    <table>
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>Bank Transactions</th>
                                <th>Service Transactions</th>
                                <th>Total Income</th>
                                <th>Submitted</th>
                            </tr>
                        </thead>
                        <tbody id="agencyBankDailyReportsTable"></tbody>
                    </table>
                </div>
            </section>


            <section id="ownerCapitalPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Business Startup Capital</h2>
                        <p>Assign startup products and calculated capital to Cashier, Stock Manager, JIBU, Agency
                            Banking, MTN Express Shop, and Airtel Money Shop accounts.
                        </p>
                    </div>
                </div>

                <div class="table-box capital-assignment-panel">
                    <h3>Assign Startup Products</h3>
                    <form id="businessCapitalForm" class="capital-assignment-form">
                        <div class="capital-form-field">
                            <label for="capitalAccountSelect">Business account</label>
                            <select id="capitalAccountSelect" required>
                                <option value="">Select account</option>
                            </select>
                        </div>
                        <div class="capital-assigned-products-heading">
                            <div>
                                <h4>Products issued at startup</h4>
                                <p>Enter quantity and value per item; capital is calculated automatically.</p>
                            </div>
                            <button type="button" class="action-button" onclick="addOwnerStartupProduct()">+ Add
                                Product</button>
                        </div>
                        <div id="ownerStartupProducts" class="startup-capital-products"></div>
                        <div class="owner-capital-total">
                            <span>Calculated startup capital</span>
                            <strong id="ownerStartupCapitalTotal">0 RWF</strong>
                        </div>
                        <button class="primary-button" type="submit">Save / Update Assignment</button>
                    </form>
                </div>

                <div class="table-box">
                    <h3>Assigned Capital</h3>
                    <table>
                        <thead>
                            <tr>
                                <th>Account</th>
                                <th>Role</th>
                                <th>Assigned Products</th>
                                <th>Capital</th>
                                <th>Last Set</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="ownerCapitalTable"></tbody>
                    </table>
                </div>

                <div class="table-box capital-submissions-panel">
                    <h3>Submitted Business Evaluations</h3>
                    <table>
                        <thead>
                            <tr>
                                <th>Account</th>
                                <th>Role</th>
                                <th>Assigned Capital</th>
                                <th>Counted Value</th>
                                <th>Difference</th>
                                <th>Result</th>
                                <th>Submitted</th>
                                <th>Details</th>
                            </tr>
                        </thead>
                        <tbody id="ownerCapitalEvaluationsTable"></tbody>
                    </table>
                </div>

                <div id="ownerCapitalEvaluationModal" class="modal hidden"
                    onclick="if (event.target === this) closeOwnerCapitalEvaluationDetails()">
                    <div class="modal-content capital-evaluation-detail-modal">
                        <div class="modal-header">
                            <h2 id="ownerCapitalEvaluationTitle">Business Evaluation</h2>
                            <button type="button" onclick="closeOwnerCapitalEvaluationDetails()"
                                aria-label="Close details">×</button>
                        </div>
                        <div id="ownerCapitalEvaluationDetails"></div>
                    </div>
                </div>
            </section>

            <!-- ================= STOCK MANAGER ================= -->

            <section id="stockPage" class="page hidden">

                <div class="page-header">

                    <div>
                        <h2>Stock Management</h2>
                        <p>
                            Add, remove, edit and update stock.
                        </p>
                    </div>

                    <div>
                        <button type="button" class="primary-button"
                            onclick="exportStockManagerInventoryToExcel()">Export Inventory to Excel</button>
                        <button type="button" class="action-button remove" onclick="removeAllProducts()">
                            Delete All Products
                        </button>
                        <button class="primary-button" onclick="openProductModal()">
                            + Add Product
                        </button>
                    </div>

                </div>


                <div class="table-box inventory-table-box">

                    <div class="stock-search-toolbar">
                        <label for="stockSearch">Search products</label>
                        <input id="stockSearch" type="search" placeholder="Product name or category..."
                            oninput="renderStock()">
                        <span id="stockSearchCount" aria-live="polite"></span>
                    </div>

                    <table class="inventory-table">

                        <thead>

                            <tr>

                                <th>Product</th>
                                <th>Category</th>
                                <th>Price</th>
                                <th>Quantity</th>
                                <th>Status</th>
                                <th>Actions</th>

                            </tr>

                        </thead>

                        <tbody id="stockTable"></tbody>

                    </table>

                </div>

            </section>

            <section id="stockProfitPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Product Profit Calculator</h2>
                        <p>Select purchased products and enter purchase costs. Profit is calculated as expected sales
                            minus purchase cost.</p>
                    </div>
                </div>

                <section class="stock-request-card" aria-labelledby="profitProductsTitle">
                    <div class="stock-request-section-heading">
                        <div>
                            <h3 id="profitProductsTitle">Purchased products</h3>
                            <p>Add multiple products to calculate each product and the combined totals.</p>
                        </div>
                        <span class="stock-request-count"><b id="profitProductCount">0</b> products</span>
                    </div>

                    <div id="profitProductLines" class="stock-request-items"></div>

                    <button type="button" class="add-request-item" onclick="addProfitProductLine()">
                        + Add Product
                    </button>

                    <div class="profit-summary" aria-live="polite">
                        <div>
                            <span>Total purchase cost</span>
                            <strong id="profitPurchaseTotal">—</strong>
                        </div>
                        <div>
                            <span>Expected sales</span>
                            <strong id="profitSalesTotal">—</strong>
                        </div>
                        <div>
                            <span>Expected profit</span>
                            <strong id="profitGrandTotal">—</strong>
                        </div>
                    </div>
                    <p id="profitCalculationHint" class="profit-calculation-hint" aria-live="polite">
                        Select products and enter their purchase cost to calculate the profit.
                    </p>
                    <div class="profit-receipt-upload">
                        <label for="profitPurchaseReceipt">Purchased product receipt (PDF) *</label>
                        <input id="profitPurchaseReceipt" type="file" accept=".pdf,application/pdf" required
                            onchange="updateStockProfitCalculator()">
                        <small>Attach the purchase receipt PDF. It will be available to the Business Owner after
                            submission.</small>
                    </div>
                    <div class="stock-request-submit-bar">
                        <span>Send the completed report and purchase receipt to the Business Owner.</span>
                        <button id="submitProfitReportButton" type="button" class="primary-button"
                            onclick="submitStockProfitReport()" disabled>
                            Submit to Business Owner
                        </button>
                    </div>
                </section>
            </section>

            <section id="ownerStockProfitReportsPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Product Profit Reports</h2>
                        <p>Review multi-product purchase and expected-profit calculations submitted by the Stock
                            Manager.</p>
                    </div>
                </div>
                <div id="ownerStockProfitReports" class="stock-profit-reports"></div>
            </section>

            <section id="ownerPurchasedReceiptsPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Purchased Receipts</h2>
                        <p>View PDF receipts submitted with product purchase and profit reports.</p>
                    </div>
                </div>
                <div id="ownerPurchasedReceipts" class="table-box"></div>
            </section>

            <!-- ================= STOCK STATUS ================= -->

            <section id="stockStatusPage" class="page hidden">

                <div class="page-header">

                    <div>
                        <h2>Stock Status</h2>
                        <p>
                            Check product availability.
                        </p>
                    </div>

                </div>


                <div id="stockStatusGrid" class="status-grid"></div>

            </section>


            <!-- ================= CASHIER ================= -->

            <section id="salesPage" class="page hidden">

                <div class="page-header">

                    <div>

                        <h2>Product Sales</h2>

                        <p>
                            Sell products from your available stock and issue receipts.
                        </p>

                    </div>

                </div>


                <div class="sales-layout">


                    <!-- PRODUCT SELECTION -->

                    <div class="sales-products">

                        <h3>Select Product</h3>

                        <select id="cashierProduct" onchange="showSelectedProduct()">

                            <option value="">
                                Select Product
                            </option>

                        </select>


                        <div class="selected-product">

                            <h3 id="selectedProductName">
                                No product selected
                            </h3>

                            <p>
                                Unit Price:
                                <b id="selectedProductPrice">
                                    0 RWF
                                </b>
                            </p>

                            <p>
                                Available:
                                <b id="selectedProductStock">
                                    0
                                </b>
                            </p>

                        </div>


                        <div class="quantity-control">

                            <button onclick="decreaseSaleQuantity()">
                                −
                            </button>

                            <input id="saleQuantity" type="number" value="1" min="1">

                            <button onclick="increaseSaleQuantity()">
                                +
                            </button>

                        </div>


                        <button class="primary-button full" onclick="addProductToSale()">
                            ADD TO SALE
                        </button>

                    </div>


                    <!-- CART -->

                    <div class="sales-cart">

                        <h3>Current Sale</h3>

                        <div id="cart" class="cart"></div>


                        <div class="sale-calculator">

                            <div>
                                <span>Subtotal</span>
                                <strong id="subtotal">
                                    0 RWF
                                </strong>
                            </div>

                        </div>

                        <fieldset class="payment-method">
                            <legend>Payment method</legend>
                            <label class="payment-option">
                                <input type="radio" name="paymentMethod" value="CASH" checked onchange="updatePaymentMethodFields()">
                                <span>💵 Cash</span>
                            </label>
                            <label class="payment-option hidden" id="mobileMoneyOption">
                                <input type="radio" name="paymentMethod" value="MOBILE_MONEY" onchange="updatePaymentMethodFields()">
                                <span>📱 Mobile Money</span>
                            </label>
                        </fieldset>

                        <div id="cashPaymentFields" class="sale-calculator">
                            <div>
                                <label for="amountPaid">Amount Paid</label>
                                <input id="amountPaid" type="number" min="0" inputmode="numeric" placeholder="Enter amount"
                                    oninput="calculateChange()">
                            </div>

                            <div>
                                <span>Change</span>
                                <strong id="change">
                                    0 RWF
                                </strong>
                            </div>
                        </div>

                        <div id="mobileMoneyFields" class="mobile-money-fields hidden">
                            <label for="momoPhone">Customer mobile-money number</label>
                            <input id="momoPhone" type="tel" inputmode="tel" placeholder="07XXXXXXXX" autocomplete="off">
                            <label for="momoProvider">Network</label>
                            <select id="momoProvider">
                                <option value="">Detect from number</option>
                            </select>
                            <small>The customer approves the payment on their phone with their PIN. The sale is saved only after the money is received.
                                <span id="momoTestBadge" class="test-badge hidden">Test mode</span></small>
                        </div>

                        <input type="tel" id="customerPhone" placeholder="Customer phone number (optional)">


                        <button id="completeSaleButton" class="success-button full" onclick="completeSale()">
                            COMPLETE SALE
                        </button>

                    </div>

                </div>

            </section>



            <!-- ================= CASHIER STOCK ================= -->
            <section id="cashierStockPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>My Stock</h2>
                    </div>
                    <div>
                        <button id="inventoryCreateProductButton" type="button" class="primary-button" onclick="openInventoryProductModal()">+ Create Product</button>
                        <button id="ownShopAddProductButton" type="button" class="primary-button hidden" onclick="openOwnShopProductModal()">+ Add My Product</button>
                        <button id="cashierStockRequestButton" type="button" class="primary-button" onclick="showPage('cashierStockRequestPage')">+ Request Stock</button>
                        <button id="cashierInventoryExportButton" type="button" class="primary-button hidden"
                            onclick="exportCashierInventoryToExcel()">Export Inventory to Excel</button>
                    </div>
                </div>

                <div class="table-box inventory-table-box">
                    <table class="inventory-table">
                        <thead>
                            <tr>
                                <th>Product</th>
                                <th>Category</th>
                                <th>Unit Price</th>
                                <th>My Quantity</th>
                                <th>Status</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody id="cashierStockTable"></tbody>
                    </table>
                </div>

                <div class="table-box">
                    <h3>My Stock Requests</h3>
                    <table>
                        <thead>
                            <tr>
                                <th>Date / Time</th>
                                <th>Product</th>
                                <th>Quantity</th>
                                <th>Total Amount</th>
                                <th>Status</th>
                                <th>Approved By</th>
                            </tr>
                        </thead>
                        <tbody id="cashierRequestsTable"></tbody>
                    </table>
                </div>
            </section>

            <!-- ================= CASHIER STOCK REQUEST PAGE ================= -->
            <section class="page hidden" id="cashierStockRequestPage">
                <div class="page-header stock-request-page-header">
                    <div>
                        <h2>Request Stock</h2>
                        <p>Choose the products and quantities you need. The reviewer will review each item.</p>
                    </div>
                </div>

                <section class="stock-request-card" aria-labelledby="requestBuilderTitle">
                    <div class="stock-request-section-heading">
                        <div>
                            <h3 id="requestBuilderTitle">Requested products</h3>
                            <p>Add one or more products to this request.</p>
                        </div>
                        <span class="stock-request-count"><b id="requestProductCount">0</b> items</span>
                    </div>

                    <div id="requestItems" class="stock-request-items"></div>

                    <button type="button" class="add-request-item" onclick="addStockRequestLine()">
                        + Add Product
                    </button>

                    <div class="stock-request-submit-bar">
                        <div>
                            <span>Combined total</span>
                            <strong id="requestTotalAmount">0 RWF</strong>
                        </div>
                        <button type="button" class="primary-button" onclick="submitStockRequest()">
                            Send Request
                        </button>
                    </div>
                </section>

                <section class="stock-request-card stock-request-history-card" aria-labelledby="myRequestsTitle">
                    <div class="stock-request-section-heading">
                        <div>
                            <h3 id="myRequestsTitle">My Requests</h3>
                            <p>Track review status and approvals.</p>
                        </div>
                    </div>
                    <div id="myStockRequestsList" class="stock-request-history"></div>
                </section>
            </section>

            <!-- ================= CASHIER DAILY ACTIVITY ================= -->
            <section id="cashierDailyPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Daily Sales &amp; Requests</h2>
                        <p>Review your sales and stock request statuses for a selected day.</p>
                    </div>
                    <div>
                        <label for="cashierActivityDate"><b>Select Date</b></label>
                        <input type="date" id="cashierActivityDate" onchange="renderCashierDailyActivity()">
                    </div>
                </div>

                <div class="table-box">
                    <h3>My Sales</h3>
                    <table>
                        <thead>
                            <tr>
                                <th>Date / Time</th>
                                <th>Items</th>
                                <th>Total</th>
                                <th>Paid</th>
                                <th>Change</th>
                            </tr>
                        </thead>
                        <tbody id="cashierDailySalesTable"></tbody>
                    </table>
                </div>

                <div class="table-box">
                    <h3>My Stock Requests</h3>
                    <table>
                        <thead>
                            <tr>
                                <th>Date / Time</th>
                                <th>Product</th>
                                <th>Quantity</th>
                                <th>Total Amount</th>
                                <th>Status</th>
                                <th>Reviewed By</th>
                            </tr>
                        </thead>
                        <tbody id="cashierDailyRequestsTable"></tbody>
                    </table>
                </div>
            </section>

            <section id="startupCapitalPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Startup Capital Self-Evaluation</h2>
                        <p>Enter available cash and funds, then count any startup products currently held by your
                            business. Product values use Stock Manager prices, and counted quantities cannot exceed your
                            stock.</p>
                    </div>
                </div>

                <div class="capital-summary-grid">
                    <div class="capital-summary-item">
                        <span>Owner-assigned capital</span>
                        <strong id="assignedCapitalDisplay">Not assigned</strong>
                    </div>
                    <div class="capital-summary-item">
                        <span>Product value</span>
                        <strong id="startupProductsValue">0 RWF</strong>
                    </div>
                    <div class="capital-summary-item capital-total-item">
                        <span>Total counted value</span>
                        <strong id="startupAssetsTotal">0 RWF</strong>
                    </div>
                    <div class="capital-summary-item">
                        <span>Difference</span>
                        <strong id="capitalVarianceValue">-</strong>
                    </div>
                </div>

                <form id="startupCapitalForm">
                    <div class="table-box capital-entry-panel">
                        <div class="capital-entry-heading">
                            <div>
                                <h3>Cash and mobile funds</h3>
                                <p>Enter the money immediately available or held for the business in this evaluation.
                                </p>
                            </div>
                        </div>

                        <div class="capital-extra-fields">
                            <label class="capital-cash-field" for="startupCapitalCash">
                                Cash on hand (RWF)
                                <input id="startupCapitalCash" type="number" min="0" step="any" value="0">
                            </label>

                            <label class="capital-cash-field" for="startupCapitalMobileMoney">
                                Mobile phone available money (RWF)
                                <input id="startupCapitalMobileMoney" type="number" min="0" step="any" value="0">
                            </label>

                            <label class="capital-cash-field" for="startupCapitalUnpaidLoans">
                                Loans for unpaid (RWF)
                                <input id="startupCapitalUnpaidLoans" type="number" min="0" step="any" value="0">
                            </label>

                            <label class="capital-cash-field" for="startupCapitalDepositMoney">
                                Depance money (RWF)
                                <input id="startupCapitalDepositMoney" type="number" min="0" step="any" value="0">
                            </label>
                        </div>

                        <div class="capital-entry-heading capital-products-heading">
                            <div>
                                <h3>Startup products</h3>
                                <p>Select an in-stock product to fill its Stock Manager price and calculate line and
                                    capital totals automatically.</p>
                            </div>
                            <button class="action-button" type="button" onclick="addStartupCapitalProduct()">+ Add
                                Product</button>
                        </div>

                        <div id="startupCapitalProducts" class="startup-capital-products"></div>

                        <div class="capital-evaluation-result">
                            <span id="capitalEvaluationStatus" class="capital-status unassigned">Waiting for
                                owner-assigned capital</span>
                            <p id="capitalEvaluationMessage">Your total will be compared with the capital assigned by
                                the Business Owner.</p>
                        </div>

                        <div class="capital-evaluation-actions">
                            <button class="action-button" type="submit">Save Draft</button>
                            <button class="primary-button" type="button"
                                onclick="submitStartupCapitalEvaluation()">Submit to
                                Business Owner</button>
                        </div>
                        <p id="capitalEvaluationUpdated" class="capital-updated-at"></p>
                    </div>
                </form>
            </section>

            <!-- ================= JIBU STARTUP MATERIALS ================= -->
            <section id="jibuStartupMaterialsPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Business Startup Materials</h2>
                        <p>View your assigned materials and current quantities.</p>
                    </div>
                </div>

                <div class="table-box">
                    <table>
                        <thead>
                            <tr>
                                <th>Material</th>
                                <th>Quantity</th>
                                <th>Status</th>
                                <th>Last Updated</th>
                            </tr>
                        </thead>
                        <tbody id="jibuStartupMaterialsTable"></tbody>
                    </table>
                </div>
            </section>

            <section id="cashierStartupMaterialsPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Business Startup Materials</h2>
                        <p>View materials assigned to your business and their current quantities.</p>
                    </div>
                </div>

                <div class="table-box">
                    <table>
                        <thead>
                            <tr>
                                <th>Material</th>
                                <th>Quantity</th>
                                <th>Status</th>
                                <th>Last Updated</th>
                            </tr>
                        </thead>
                        <tbody id="cashierStartupMaterialsTable"></tbody>
                    </table>
                </div>
            </section>

            <!-- ================= STOCK MANAGER REQUESTS ================= -->
            <section id="stockRequestsPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Cashier Stock Requests</h2>
                        <p>Review pending requests and approve or reject them.</p>
                    </div>
                </div>

                <div class="table-box">
                    <table>
                        <thead>
                            <tr>
                                <th>Date / Time</th>
                                <th>Cashier</th>
                                <th>Product</th>
                                <th>Quantity</th>
                                <th>Total Amount</th>
                                <th>Status</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="stockRequestsTable"></tbody>
                    </table>
                </div>
            </section>

            <!-- ================= STARTUP MATERIALS MANAGEMENT ================= -->
            <section id="startupMaterialsManagerPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Startup Materials Inventory</h2>
                        <p>Assign materials to JIBU or Cashier businesses and record received, damaged, or sold/used
                            quantities.</p>
                    </div>
                    <div class="startup-material-target">
                        <label for="startupMaterialJibuSelect">Business account</label>
                        <select id="startupMaterialJibuSelect" onchange="renderStartupMaterialsManager()">
                            <option value="">Select JIBU or Cashier account</option>
                        </select>
                    </div>
                </div>

                <div class="table-box">
                    <h3>Add Startup Material</h3>
                    <form id="startupMaterialForm" class="startup-material-form">
                        <div class="startup-material-field">
                            <label for="startupMaterialImage">Material image</label>
                            <input id="startupMaterialImage" type="file" accept="image/*">
                            <img id="startupMaterialImagePreview" class="startup-material-preview hidden"
                                alt="Material preview">
                        </div>
                        <div class="startup-material-field">
                            <label for="startupMaterialName">Material name</label>
                            <input id="startupMaterialName" type="text" required>
                        </div>
                        <div class="startup-material-field">
                            <label for="startupMaterialQuantity">Starting quantity</label>
                            <input id="startupMaterialQuantity" type="number" min="0" step="1" required>
                        </div>
                        <button class="primary-button" type="submit">Add Material</button>
                    </form>
                </div>

                <div class="table-box">
                    <h3>Material Inventory</h3>
                    <table>
                        <thead>
                            <tr>
                                <th>Material</th>
                                <th>Current Quantity</th>
                                <th>Quantity Change</th>
                                <th>Reason</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="startupMaterialsManagerTable"></tbody>
                    </table>
                </div>
            </section>

            <!-- ================= WAITER PURCHASE ORDERS ================= -->
            <section id="waiterOrderPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>New Purchase Order</h2>
                        <p>Create a client order for the cashier. The order remains unpaid until the cashier approves it.</p>
                    </div>
                </div>
                <div class="sales-layout">
                    <div class="sales-products">
                        <h3>Select Product</h3>
                        <select id="waiterProduct" onchange="showWaiterSelectedProduct()">
                            <option value="">Select Product</option>
                        </select>
                        <div class="selected-product">
                            <h3 id="waiterSelectedProductName">No product selected</h3>
                            <p>Unit Price: <b id="waiterSelectedProductPrice">0 RWF</b></p>
                        </div>
                        <div class="quantity-control">
                            <button type="button" onclick="decreaseWaiterQuantity()">−</button>
                            <input id="waiterQuantity" type="number" value="1" min="1">
                            <button type="button" onclick="increaseWaiterQuantity()">+</button>
                        </div>
                        <button type="button" class="primary-button full" onclick="addProductToWaiterOrder()">ADD TO ORDER</button>
                    </div>
                    <div class="sales-cart">
                        <h3>Client Order</h3>
                        <div id="waiterCart" class="cart"></div>
                        <div class="sale-calculator">
                            <div><span>Total</span><strong id="waiterOrderTotal">0 RWF</strong></div>
                        </div>
                        <input type="text" id="waiterCustomerName" placeholder="Client name">
                        <input type="tel" id="waiterCustomerPhone" placeholder="Client phone number">
                        <div class="waiter-table-field">
                            <label for="waiterTableNumber">Table or VIP area</label>
                            <div class="waiter-table-select-wrap">
                                <select id="waiterTableNumber" class="waiter-table-select">
                                    <option value="">Choose seating (optional)</option>
                                    <optgroup label="Dining tables">
                                        <option value="TABLE 1">TABLE 1</option>
                                        <option value="TABLE 2">TABLE 2</option>
                                        <option value="TABLE 3">TABLE 3</option>
                                        <option value="TABLE 4">TABLE 4</option>
                                    </optgroup>
                                    <optgroup label="VIP">
                                        <option value="VIP 1">VIP 1</option>
                                        <option value="VIP 2">VIP 2</option>
                                    </optgroup>
                                </select>
                            </div>
                            <small>Select where the client will be seated.</small>
                        </div>
                        <button type="button" class="success-button full" onclick="submitWaiterOrder()">SEND TO CASHIER</button>
                    </div>
                </div>
            </section>

            <section id="waiterOrdersPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>My Purchase Orders</h2>
                        <p>Track unpaid and cashier-approved client orders.</p>
                    </div>
                </div>
                <div id="waiterOrdersTable" class="table-box order-table"></div>
            </section>

            <section id="cashierOrdersPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Waiter Purchase Orders</h2>
                        <p>Only the cashier can approve an order after payment is received.</p>
                    </div>
                </div>
                <div id="cashierOrdersTable" class="table-box order-table"></div>
            </section>


            <!-- ================= RECEIPT ================= -->

            <section id="receiptPage" class="page hidden">

                <div class="page-header">

                    <h2>Client Receipt</h2>

                    <button class="primary-button" onclick="printReceipt()">
                        🖨 PRINT RECEIPT
                    </button>

                </div>


                <div id="receipt" class="receipt">

                    <div class="receipt-header">

                        <img id="receiptLogo" src="" alt="Bar Logo" class="receipt-logo hidden">

                        <div id="receiptDefaultLogo" class="receipt-default-logo">
                            🍺
                        </div>

                        <h1 id="receiptBarName">
                            CHEZ PAPA PRINCE BAR
                        </h1>

                        <p id="receiptSubtitle" class="receipt-subtitle">RECEIPT</p>

                        <p id="receiptBarLocation" class="receipt-contact">
                            Kigali, Rwanda
                        </p>

                        <p id="receiptBarPhone" class="receipt-contact"></p>

                    </div>


                    <div class="receipt-divider"></div>


                    <div class="receipt-information">

                        <p>
                            <strong>Receipt</strong>
                            <span id="receiptNumber"></span>
                        </p>

                        <p>
                            <strong>Date</strong>
                            <span id="receiptDate"></span>
                        </p>

                        <p>
                            <strong>Cashier</strong>
                            <span id="receiptCashier"></span>
                        </p>

                        <p>
                            <strong>Customer</strong>
                            <span id="receiptCustomer"></span>
                        </p>

                        <p>
                            <strong>Waiter</strong>
                            <span id="receiptWaiter"></span>
                        </p>

                        <p>
                            <strong>Table / Ref.</strong>
                            <span id="receiptTable"></span>
                        </p>

                    </div>


                    <div class="receipt-divider"></div>


                    <table class="receipt-items-table">
                        <tbody id="receiptItems"></tbody>
                    </table>


                    <div class="receipt-divider"></div>


                    <div class="receipt-total">

                        <p>
                            TOTAL
                            <strong id="receiptTotal">
                                0 RWF
                            </strong>
                        </p>

                        <p>
                            PAID
                            <strong id="receiptPaid">
                                0 RWF
                            </strong>
                        </p>

                        <p>
                            CHARGE
                            <strong id="receiptChange">
                                0 RWF
                            </strong>
                        </p>

                        <p>
                            PAYMENT
                            <strong id="receiptPaymentMethod">Cash</strong>
                        </p>

                        <p id="receiptPaymentReferenceRow" class="hidden">
                            REFERENCE
                            <strong id="receiptPaymentReference"></strong>
                        </p>

                    </div>


                    <div class="receipt-divider"></div>


                    <div class="receipt-thank">

                        <p>Thank you for your purchase!</p>
                        <span>We look forward to serving you again.</span>

                    </div>

                </div>

            </section>



            <!-- ================= DAILY ACTIVITIES ================= -->
            <section id="activitiesPage" class="page hidden owner-activities-page">
                <div class="page-header owner-activities-header">
                    <div>
                        <h2>Daily Activities</h2>
                        <p>Business overview for the selected day.</p>
                    </div>
                    <div class="activity-date-filter">
                        <label for="activityDate">Activity date</label>
                        <input type="date" id="activityDate" onchange="renderDailyActivities()">
                    </div>
                </div>

                <div class="dashboard-cards owner-activity-summary">
                    <div class="dashboard-card activity-metric activity-sales-metric">
                        <div class="card-icon">🛒</div>
                        <div>
                            <h3 id="activitySalesCount">0</h3>
                            <p>Sales</p>
                        </div>
                    </div>
                    <div class="dashboard-card activity-metric activity-requests-metric">
                        <div class="card-icon">📦</div>
                        <div>
                            <h3 id="activityRequestCount">0</h3>
                            <p>Stock Requests</p>
                        </div>
                    </div>
                    <div class="dashboard-card activity-metric activity-revenue-metric">
                        <div class="card-icon">💰</div>
                        <div>
                            <h3 id="activitySalesAmount">0 RWF</h3>
                            <p>Sales Amount</p>
                        </div>
                    </div>
                    <div class="dashboard-card activity-metric activity-staff-metric">
                        <div class="card-icon">👤</div>
                        <div>
                            <h3 id="activityUserCount">0</h3>
                            <p>Users Active</p>
                        </div>
                    </div>
                </div>

                <div class="table-box activity-panel">
                    <div class="activity-panel-heading">
                        <div>
                            <h3>Stock Requests</h3>
                            <p>Submitted and reviewed on this date.</p>
                        </div>
                    </div>
                    <table>
                        <thead>
                            <tr>
                                <th>Date / Time</th>
                                <th>Cashier</th>
                                <th>Product</th>
                                <th>Quantity</th>
                                <th>Total Amount</th>
                                <th>Status</th>
                                <th>Stock Manager</th>
                            </tr>
                        </thead>
                        <tbody id="dailyRequestsTable"></tbody>
                    </table>
                </div>

                <div class="table-box activity-panel">
                    <div class="activity-panel-heading">
                        <div>
                            <h3>Sales</h3>
                            <p>Completed cashier transactions.</p>
                        </div>
                    </div>
                    <table>
                        <thead>
                            <tr>
                                <th>Date / Time</th>
                                <th>Cashier</th>
                                <th>Items</th>
                                <th>Total</th>
                                <th>Paid</th>
                                <th>Change</th>
                            </tr>
                        </thead>
                        <tbody id="dailySalesTable"></tbody>
                    </table>
                </div>

                <div class="table-box activity-panel">
                    <div class="activity-panel-heading">
                        <div>
                            <h3>Staff Activity</h3>
                            <p>Sign-ins and recorded actions.</p>
                        </div>
                    </div>
                    <table>
                        <thead>
                            <tr>
                                <th>Date / Time</th>
                                <th>User</th>
                                <th>Role</th>
                                <th>Activity</th>
                                <th>Details</th>
                            </tr>
                        </thead>
                        <tbody id="dailyActivitiesTable"></tbody>
                    </table>
                </div>
            </section>

            <!-- ================= IT USERS ================= -->

            <section id="usersPage" class="page hidden">

                <div class="page-header">

                    <div>

                        <h2>System Users</h2>

                        <p>
                            IT System Manager can manage all users.
                        </p>

                    </div>

                    <button class="primary-button" onclick="openWorkerModal()">
                        + Create User
                    </button>

                </div>


                <div class="table-box">

                    <table>

                        <thead>

                            <tr>
                                <th>Photo</th>
                                <th>Name</th>
                                <th>Phone</th>
                                <th>Role</th>
                                <th>Access</th>
                                <th>Action</th>
                            </tr>

                        </thead>

                        <tbody id="usersTable"></tbody>

                    </table>

                </div>

                <div id="pendingUserApprovalsBox" class="table-box">
                    <div class="page-header">
                        <div>
                            <h3>Pending User Approvals</h3>
                            <p>Review and approve previously submitted account requests.</p>
                        </div>
                    </div>
                    <table>
                        <thead>
                            <tr>
                                <th>Name</th>
                                <th>Phone</th>
                                <th>Requested</th>
                                <th>Assign Role</th>
                                <th>Review</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="pendingUserApprovalsTable"></tbody>
                    </table>
                </div>

                <div id="passwordResetRequestsBox" class="table-box">
                    <div class="page-header">
                        <div>
                            <h3>Password Reset Requests</h3>
                            <p>Review requests from locked users. Resetting a password unlocks that account.</p>
                        </div>
                    </div>
                    <table>
                        <thead>
                            <tr>
                                <th>Name</th>
                                <th>Username</th>
                                <th>Role</th>
                                <th>Requested</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="passwordResetRequestsTable"></tbody>
                    </table>
                </div>

                <div class="table-box">
                    <div class="page-header">
                        <div>
                            <h3>Sign-in Activity</h3>
                            <p>Login successes, failed attempts, and account lockouts.</p>
                        </div>
                        <div>
                            <label for="loginAuditDate">Activity date</label>
                            <input type="date" id="loginAuditDate" onchange="renderLoginAudit()">
                        </div>
                    </div>
                    <table>
                        <thead>
                            <tr>
                                <th>Date / Time</th>
                                <th>User</th>
                                <th>Role</th>
                                <th>Event</th>
                                <th>Details</th>
                            </tr>
                        </thead>
                        <tbody id="loginAuditTable"></tbody>
                    </table>
                </div>

            </section>


            <!-- ================= IT SETTINGS ================= -->

            <section id="settingsPage" class="page hidden">

                <div class="page-header">

                    <h2>Business &amp; Receipt Settings</h2>

                    <p>These business details appear on client receipts. Only the IT System Manager can edit them.</p>

                </div>


                <div class="settings-box">

                    <label>Bar Name</label>

                    <input id="businessName" type="text">


                    <label>Location</label>

                    <input id="businessLocation" type="text">


                    <label>Business Phone</label>

                    <input id="businessPhone" type="text">


                    <label>Bar Logo</label>

                    <input id="businessLogo" type="file" accept="image/*" onchange="loadBusinessLogo(event)">

                    <small>Choose an image up to 1 MB.</small>
                    <img id="businessLogoPreview" class="business-logo-preview hidden" alt="Business logo preview">


                    <button class="primary-button" onclick="saveBusinessSettings()">
                        SAVE SETTINGS
                    </button>

                </div>

            </section>

            <!-- ================= MOBILE MONEY PAYMENTS ================= -->
            <section id="paymentsPage" class="page hidden">
                <div class="page-header">
                    <div>
                        <h2>Mobile Money Payments</h2>
                        <p>Payments collected through pawaPay. Completed payments that are not linked to a sale need reconciliation.</p>
                    </div>
                    <button type="button" class="secondary-button" onclick="renderPaymentsPage()">Refresh</button>
                </div>
                <div class="table-toolbar">
                    <label class="visually-hidden" for="paymentsSearch">Search payments</label>
                    <input id="paymentsSearch" type="search" placeholder="Search cashier, phone or reference" oninput="filterPaymentsTable()">
                    <label class="visually-hidden" for="paymentsStatusFilter">Filter by status</label>
                    <select id="paymentsStatusFilter" onchange="filterPaymentsTable()">
                        <option value="">All statuses</option>
                        <option value="COMPLETED">Received</option>
                        <option value="PROCESSING">Waiting for customer</option>
                        <option value="PENDING">Checking</option>
                        <option value="FAILED">Failed</option>
                    </select>
                    <span id="paymentsSummary" class="table-summary"></span>
                </div>
                <div class="table-container">
                    <table>
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>Cashier</th>
                                <th>Phone</th>
                                <th>Network</th>
                                <th>Amount</th>
                                <th>Status</th>
                                <th>Sale</th>
                                <th>Reference</th>
                            </tr>
                        </thead>
                        <tbody id="paymentsTable"></tbody>
                    </table>
                </div>
            </section>

        </main>

    </div>


    <!-- ================= WORKER MODAL ================= -->

    <div id="workerModal" class="modal hidden">

        <div class="modal-content">

            <div class="modal-header">

                <h2>Create User Account</h2>

                <button onclick="closeWorkerModal()">
                    ×
                </button>

            </div>


            <form id="workerForm">

                <label>Full Names *</label>

                <input id="workerName" type="text" required>


                <label>Profile Photo *</label>

                <div class="profile-upload">

                    <img id="profilePreview" src="assets/avatar-placeholder.svg" alt="Profile preview">

                    <input type="file" id="workerImage" accept=".jpg,.jpeg" required>

                    <small>
                        Only JPG/JPEG images allowed.
                    </small>

                </div>


                <div class="profile-field-grid">
                    <div>
                        <label for="workerFatherName">Father's full name *</label>
                        <input id="workerFatherName" type="text" required>
                    </div>
                    <div>
                        <label for="workerFatherPhone">Father's phone number *</label>
                        <input id="workerFatherPhone" type="tel" required>
                    </div>
                    <div>
                        <label for="workerMotherName">Mother's full name *</label>
                        <input id="workerMotherName" type="text" required>
                    </div>
                    <div>
                        <label for="workerMotherPhone">Mother's phone number *</label>
                        <input id="workerMotherPhone" type="tel" required>
                    </div>
                    <div>
                        <label for="workerPhone">Applicant's phone number *</label>
                        <input id="workerPhone" type="tel" required>
                    </div>
                    <div>
                        <label for="workerEmail">Email address</label>
                        <input id="workerEmail" type="email" maxlength="190" autocomplete="off" placeholder="Optional">
                    </div>
                    <div>
                        <label for="workerGender">Gender *</label>
                        <select id="workerGender" required>
                            <option value="">Select gender</option>
                            <option value="Female">Female</option>
                            <option value="Male">Male</option>
                            <option value="Other">Other</option>
                        </select>
                    </div>
                </div>


                <label>Address *</label>

                <div class="address-grid">

                    <input id="workerProvince" type="text" placeholder="Province" required>
                    <input id="workerDistrict" type="text" placeholder="District" required>
                    <input id="workerSector" type="text" placeholder="Sector" required>
                    <input id="workerCell" type="text" placeholder="Cell" required>
                    <input id="workerVillage" type="text" placeholder="Village" required>

                </div>


                <label id="workerNationalIdLabel" for="workerNationalId">National ID PDF *</label>

                <div class="profile-upload">

                    <input type="file" id="workerNationalId" accept=".pdf" required>

                    <small>
                        Only PDF files are allowed for national ID.
                    </small>

                </div>

                <label id="workerCapitalContractLabel" for="workerCapitalContract">Capital Contract PDF *</label>
                <div class="profile-upload">
                    <input type="file" id="workerCapitalContract" accept=".pdf,application/pdf" required>
                    <small>Only PDF files are allowed for the capital contract.</small>
                </div>

                <label>Username *</label>

                <input id="workerUsername" type="text" required>


                <label for="workerPassword">Password *</label>
                <div class="password-field">
                    <input id="workerPassword" type="password" autocomplete="new-password" minlength="8" required>
                    <button type="button" class="password-toggle" data-password-toggle="workerPassword"
                        aria-controls="workerPassword" aria-pressed="false" aria-label="Show password">Show</button>
                </div>
                <small>Use 8 or more characters with uppercase and lowercase letters, a number, and a symbol.</small>

                <label for="workerPasswordConfirm">Retype Password *</label>
                <div class="password-field">
                    <input id="workerPasswordConfirm" type="password" autocomplete="new-password" minlength="8"
                        required>
                    <button type="button" class="password-toggle" data-password-toggle="workerPasswordConfirm"
                        aria-controls="workerPasswordConfirm" aria-pressed="false"
                        aria-label="Show password">Show</button>
                </div>


                <label>Organization Role *</label>

                <select id="workerRole" required>

                    <option value="">
                        Select Role
                    </option>

                    <option value="BUSINESS OWNER">
                        BUSINESS OWNER
                    </option>

                    <option value="STOCK MANAGER">
                        STOCK MANAGER
                    </option>

                    <option value="CASHIER">
                        CASHIER
                    </option>
                    <option value="WAITER">
                        WAITER
                    </option>

                    <option value="JIBU">
                        JIBU
                    </option>

                    <option value="AGENCY BANKING">AGENCY BANKING</option>
                    <option value="MTN EXPRESS SHOP">MTN EXPRESS SHOP</option>
                    <option value="AIRTEL MONEY SHOP">AIRTEL MONEY SHOP</option>

                </select>


                <button class="primary-button full" type="submit">
                    CREATE PROFILE
                </button>

            </form>

        </div>

    </div>

    <div id="workerDetailModal" class="modal hidden">
        <div class="modal-content worker-detail-modal">
            <div class="modal-header">
                <h2>Worker Profile</h2>
                <button type="button" onclick="closeWorkerDetailModal()">×</button>
            </div>
            <div id="workerDetailContent" class="worker-detail-content"></div>
        </div>
    </div>

    <div id="profileModal" class="modal hidden">
        <div class="modal-content">
            <div class="modal-header">
                <h2>My Profile</h2>
                <button type="button" onclick="closeProfileModal()" aria-label="Close profile">×</button>
            </div>
            <form id="profileForm">
                <label for="profileName">Full names</label>
                <input id="profileName" type="text" readonly aria-describedby="profileIdentityHint">

                <label for="profileUsername">Username</label>
                <input id="profileUsername" type="text" readonly aria-describedby="profileIdentityHint">
                <small id="profileIdentityHint">Your name and username identify your sales and reports. Ask the IT System Manager to change them.</small>

                <label for="profilePhone">Phone number *</label>
                <input id="profilePhone" type="tel" required autocomplete="tel">

                <label for="profileEmail">Email address</label>
                <input id="profileEmail" type="email" maxlength="190" autocomplete="email" placeholder="Used for verification codes and notifications">

                <label>Address</label>
                <div class="address-grid">
                    <input id="profileProvince" type="text" placeholder="Province">
                    <input id="profileDistrict" type="text" placeholder="District">
                    <input id="profileSector" type="text" placeholder="Sector">
                    <input id="profileCell" type="text" placeholder="Cell">
                    <input id="profileVillage" type="text" placeholder="Village">
                </div>

                <label>Profile photo</label>
                <div class="profile-upload">
                    <img id="profileAccountPreview" src="assets/avatar-placeholder.svg" alt="Profile preview">
                    <input id="profileImage" type="file" accept=".jpg,.jpeg,image/jpeg">
                    <small>Leave empty to keep the current photo. Only JPG/JPEG images are allowed.</small>
                </div>

                <p class="profile-security-link">Password changes are made by the IT System Manager.
                    <button type="button" class="link-button" onclick="closeProfileModal(); openSecurityModal();">Manage two-step verification</button></p>

                <button class="primary-button full" type="submit">SAVE PROFILE</button>
            </form>
        </div>
    </div>

    <!-- ================= CASHIER PRODUCT MODAL ================= -->
    <div id="cashierProductModal" class="modal hidden">
        <div class="modal-content">
            <div class="modal-header">
                <h2>Create Product</h2>
                <button type="button" onclick="closeCashierProductModal()">×</button>
            </div>
            <form id="cashierProductForm">
                <label for="cashierNewProductName">Product Name *</label>
                <input id="cashierNewProductName" type="text" required>

                <label for="cashierNewProductCategory">Category</label>
                <input id="cashierNewProductCategory" type="text" placeholder="Beer, Water, Soft Drink...">

                <p>New products start with zero stock and no price. Enter only the product name and category here;
                    quantity is added later when you request stock.</p>

                <button class="primary-button full" type="submit">CREATE PRODUCT</button>
            </form>
        </div>
    </div>

    <div id="jibuProductModal" class="modal hidden">
        <div class="modal-content">
            <div class="modal-header">
                <h2>Register JIBU Product</h2>
                <button type="button" onclick="closeJibuProductModal()" aria-label="Close">×</button>
            </div>
            <form id="jibuProductForm">
                <label for="jibuProductImage">Product Image *</label>
                <input id="jibuProductImage" type="file" accept="image/*" required>
                <img id="jibuProductPreview" class="jibu-product-preview hidden" alt="Product preview">

                <label for="jibuProductName">Product Name *</label>
                <input id="jibuProductName" type="text" required>

                <label for="jibuProductPrice">Proposed Unit Price (RWF) *</label>
                <input id="jibuProductPrice" type="number" min="1" step="any" required>

                <label for="jibuProductQuantity">Quantity Requested *</label>
                <input id="jibuProductQuantity" type="number" min="1" step="1" required>

                <p>The product will have no available stock until the Stock Manager approves your request.</p>
                <button class="primary-button full" type="submit">REGISTER &amp; REQUEST STOCK</button>
            </form>
        </div>
    </div>

    <div id="ownShopProductModal" class="modal hidden"
        onclick="if (event.target === this) closeOwnShopProductModal()">
        <div class="modal-content">
            <div class="modal-header">
                <h2 id="ownShopProductModalTitle">Add My Product</h2>
                <button type="button" onclick="closeOwnShopProductModal()" aria-label="Close">×</button>
            </div>
            <form id="ownShopProductForm">
                <label for="ownShopProductName">My product name *</label>
                <input id="ownShopProductName" type="text" required>
                <label for="ownShopProductCategory">Category</label>
                <input id="ownShopProductCategory" type="text" placeholder="Product category">
                <label for="ownShopCentralProduct">Central stock product to request *</label>
                <select id="ownShopCentralProduct" required></select>
                <label for="ownShopProductPrice">Selling price (RWF) *</label>
                <input id="ownShopProductPrice" type="number" min="0.01" step="any" required>
                <label for="ownShopProductQuantity">My starting quantity *</label>
                <input id="ownShopProductQuantity" type="number" min="0" step="1" required>
                <p>Your product stays in your shop stock. Approved restock requests deduct the matching quantity from the selected central stock product.</p>
                <button id="ownShopProductSubmitButton" class="primary-button full" type="submit">ADD TO MY STOCK</button>
            </form>
        </div>
    </div>

    <div id="startupMaterialEditModal" class="modal hidden"
        onclick="if (event.target === this) closeStartupMaterialEdit()">
        <div class="modal-content">
            <div class="modal-header">
                <h2>Edit Startup Material</h2>
                <button type="button" onclick="closeStartupMaterialEdit()" aria-label="Close">×</button>
            </div>
            <form id="startupMaterialEditForm">
                <label for="startupMaterialEditName">Material name</label>
                <input id="startupMaterialEditName" type="text" required>
                <label for="startupMaterialEditImage">Replace material image</label>
                <input id="startupMaterialEditImage" type="file" accept="image/*">
                <img id="startupMaterialEditPreview" class="startup-material-preview hidden"
                    alt="Material image preview">
                <button type="submit" class="primary-button full">Save Material Details</button>
            </form>
        </div>
    </div>

    <div id="jibuDashboardProductModal" class="modal hidden"
        onclick="if (event.target === this) closeJibuDashboardProductDetails()">
        <div class="modal-content">
            <div class="modal-header">
                <h2>Product Details</h2>
                <button type="button" onclick="closeJibuDashboardProductDetails()" aria-label="Close details">×</button>
            </div>
            <div id="jibuDashboardProductDetails"></div>
        </div>
    </div>

    </main>
    </div>

    <!-- ================= PRODUCT MODAL ================= -->

    <div id="productModal" class="modal hidden">

        <div class="modal-content">

            <div class="modal-header">

                <h2>Add Product</h2>

                <button onclick="closeProductModal()">
                    ×
                </button>

            </div>


            <form id="productForm">

                <label>Product Name *</label>

                <input id="productName" type="text" required>


                <label>Category</label>

                <input id="productCategory" type="text" placeholder="Beer, Water, Soft Drink...">


                <label>Price (RWF) *</label>

                <input id="productPrice" type="number" min="0" required>


                <label>Quantity *</label>

                <input id="productQuantity" type="number" min="0" required>


                <button class="primary-button full" type="submit">
                    ADD PRODUCT
                </button>

            </form>

        </div>

    </div>

    <div id="stockRequestDetailModal" class="modal hidden"
        onclick="if (event.target === this) closeStockRequestDetails()">
        <div class="modal-content">
            <div class="modal-header">
                <h2>Stock Request Details</h2>
                <button type="button" onclick="closeStockRequestDetails()" aria-label="Close details">×</button>
            </div>
            <div id="stockRequestDetailContent"></div>
        </div>
    </div>

    <div id="stockDashboardDetailModal" class="modal hidden"
        onclick="if (event.target === this) closeStockDashboardDetails()">
        <div class="modal-content stock-dashboard-detail-modal">
            <div class="modal-header">
                <h2 id="stockDashboardDetailTitle">Dashboard Details</h2>
                <button type="button" onclick="closeStockDashboardDetails()" aria-label="Close details">×</button>
            </div>
            <div id="stockDashboardDetailBody"></div>
        </div>
    </div>



    <!-- ================= MOBILE MONEY PAYMENT DIALOG ================= -->
    <div id="paymentModal" class="modal hidden" role="dialog" aria-modal="true" aria-labelledby="paymentModalTitle">
        <div class="modal-content payment-modal-content">
            <div id="paymentStatusIcon" class="payment-status-icon" data-state="waiting" aria-hidden="true"></div>
            <h2 id="paymentModalTitle">Waiting for customer approval</h2>
            <p id="paymentModalMessage" aria-live="polite"></p>
            <dl class="payment-summary">
                <div><dt>Amount</dt><dd id="paymentSummaryAmount"></dd></div>
                <div><dt>Phone</dt><dd id="paymentSummaryPhone"></dd></div>
                <div><dt>Network</dt><dd id="paymentSummaryProvider"></dd></div>
            </dl>
            <div class="modal-actions">
                <button type="button" id="paymentCheckButton" class="secondary-button hidden">Check again</button>
                <button type="button" id="paymentCancelButton" class="secondary-button">Stop waiting</button>
                <button type="button" id="paymentDoneButton" class="primary-button hidden">Close</button>
            </div>
        </div>
    </div>

    <!-- ================= SECURITY / TWO-STEP VERIFICATION ================= -->
    <div id="securityModal" class="modal hidden" role="dialog" aria-modal="true" aria-labelledby="securityModalTitle">
        <div class="modal-content security-modal-content">
            <div class="modal-header">
                <h2 id="securityModalTitle">Account security</h2>
                <button type="button" id="securityCloseButton" onclick="closeSecurityModal()" aria-label="Close security settings">×</button>
            </div>

            <p id="securityRequiredNotice" class="form-message warning hidden">Your role requires two-step verification. Set it up to continue.</p>

            <div class="security-status-row">
                <span>Two-step verification</span>
                <strong id="securityStatus" class="security-status off">Off</strong>
            </div>

            <p id="securityMessage" class="form-message error hidden" role="alert"></p>

            <label for="securityPassword">Current password</label>
            <div class="password-field">
                <input id="securityPassword" type="password" autocomplete="current-password">
                <button type="button" class="password-toggle" data-password-toggle="securityPassword"
                    aria-controls="securityPassword" aria-pressed="false" aria-label="Show password">Show</button>
            </div>

            <div id="securityChooseStep">
                <p class="security-intro">Choose how you receive your sign-in code:</p>
                <div class="security-methods">
                    <button type="button" class="security-method" data-2fa-method="totp" onclick="startTwoFactorSetup('totp')">
                        <strong>Authenticator app</strong><span>Google or Microsoft Authenticator, Authy. Works offline. Recommended.</span>
                    </button>
                    <button type="button" class="security-method" data-2fa-method="sms" onclick="startTwoFactorSetup('sms')">
                        <strong>SMS code</strong><span>Sent to the phone number in your profile.</span>
                    </button>
                    <button type="button" class="security-method" data-2fa-method="email" onclick="startTwoFactorSetup('email')">
                        <strong>Email code</strong><span>Sent to the email address in your profile.</span>
                    </button>
                </div>
                <button type="button" id="securityDisableButton" class="link-button danger hidden" onclick="disableTwoFactor()">Turn off two-step verification</button>
            </div>

            <form id="securitySetupStep" class="hidden" onsubmit="confirmTwoFactorSetup(event)" novalidate>
                <p id="securitySetupHint" class="security-intro"></p>
                <div id="securityTotpDetails" class="totp-details hidden">
                    <span>Setup key</span>
                    <code id="securityTotpSecret"></code>
                    <a id="securityTotpLink" href="#">Open in authenticator app (on this phone)</a>
                </div>
                <label for="securityCode">6-digit code</label>
                <input id="securityCode" class="code-input" type="text" inputmode="numeric" maxlength="6"
                    autocomplete="one-time-code" placeholder="••••••">
                <div class="modal-actions">
                    <button type="button" class="secondary-button" onclick="resetSecuritySetup()">Back</button>
                    <button type="submit" id="securityConfirmButton" class="primary-button">Turn on</button>
                </div>
            </form>

            <section id="securityTestSection" class="security-test hidden" aria-labelledby="securityTestTitle">
                <h3 id="securityTestTitle">Test SMS and email delivery</h3>
                <p>Check the SMS and email settings in <code>.env</code>.</p>
                <div class="security-test-row">
                    <input id="securityTestPhone" type="tel" placeholder="07XXXXXXXX" aria-label="Test phone number">
                    <button type="button" id="securityTestSmsButton" class="secondary-button" onclick="sendTestNotification('sms')">Send test SMS</button>
                </div>
                <div class="security-test-row">
                    <input id="securityTestEmail" type="email" placeholder="name@example.com" aria-label="Test email address">
                    <button type="button" id="securityTestEmailButton" class="secondary-button" onclick="sendTestNotification('email')">Send test email</button>
                </div>
            </section>
        </div>
    </div>

    <script src="backend.js?v=<?= filemtime(__DIR__ . DIRECTORY_SEPARATOR . 'backend.js') ?>"></script>
    <script src="script.js?v=<?= filemtime(__DIR__ . DIRECTORY_SEPARATOR . 'script.js') ?>"></script>
</body>

</html>
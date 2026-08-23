const NAV_ITEMS = [
  { label: 'Dashboard', icon: 'grid', href: '/dashboard.html', roles: ['SALES_USER', 'SM', 'RSM', 'NSM', 'FINAL_APPROVER', 'CENTRAL_TEAM', 'HRBP_PAYROLL', 'MANAGEMENT', 'ADMIN'] },
  { label: 'Notifications', icon: 'bell', href: '/notifications.html', roles: ['SALES_USER', 'SM', 'RSM', 'NSM', 'FINAL_APPROVER', 'CENTRAL_TEAM', 'HRBP_PAYROLL', 'MANAGEMENT', 'ADMIN'] },

  { section: 'My Expenses', roles: ['SALES_USER'] },
  { label: 'My Expenses', icon: 'wallet', href: '/my-expenses.html', roles: ['SALES_USER'] },
  { label: 'New Expense', icon: 'plusCircle', href: '/new-expense.html', roles: ['SALES_USER'] },
  { label: 'Journey Plan', icon: 'route', href: '/journey-plan.html', roles: ['SALES_USER'] },

  // Collapsed by default — this group of review queues is only relevant to reviewers, not
  // every visitor to the page, and stays out of the way until someone actually needs it.
  { section: 'Approvals', key: 'approvals', defaultCollapsed: true },
  { label: 'ASM Review Queue', icon: 'checkShield', href: '/review-queue.html?stage=SM', roles: ['SM', 'ADMIN'] },
  { label: 'RSM Review Queue', icon: 'checkShield', href: '/review-queue.html?stage=RSM', roles: ['RSM', 'ADMIN'] },
  { label: 'NSM Review Queue', icon: 'checkShield', href: '/review-queue.html?stage=NSM', roles: ['NSM', 'ADMIN'] },
  { label: 'Central Validation Queue', icon: 'checkShield', href: '/review-queue.html?stage=CENTRAL', roles: ['CENTRAL_TEAM', 'ADMIN'] },

  { section: 'Control & Compliance', key: 'control-compliance', defaultCollapsed: true, roles: ['CENTRAL_TEAM', 'MANAGEMENT', 'ADMIN', 'HRBP_PAYROLL'] },
  { label: 'Exception Center', icon: 'alertTriangle', href: '/exceptions.html', roles: ['SM', 'RSM', 'NSM', 'CENTRAL_TEAM', 'MANAGEMENT', 'ADMIN'] },
  { label: 'Reports', icon: 'barChart', href: '/reports.html', roles: ['SM', 'RSM', 'NSM', 'FINAL_APPROVER', 'CENTRAL_TEAM', 'HRBP_PAYROLL', 'MANAGEMENT', 'ADMIN'] },
  { label: 'Final Disbursement', icon: 'bank', href: '/disbursement.html', roles: ['HRBP_PAYROLL', 'ADMIN'] },

  { section: 'Administration', key: 'administration', defaultCollapsed: true, roles: ['ADMIN'] },
  { label: 'Employee Master', icon: 'users', href: '/admin-employees.html', roles: ['ADMIN'] },
  { label: 'Designation Master', icon: 'idBadge', href: '/admin-designations.html', roles: ['ADMIN'] },
  { label: 'City Master', icon: 'pin', href: '/admin-cities.html', roles: ['ADMIN'] },
  { label: 'Policy Master', icon: 'book', href: '/admin-policy.html', roles: ['ADMIN'] },
  { label: 'Expense Cycles', icon: 'calendar', href: '/admin-cycles.html', roles: ['ADMIN'] },
  { label: 'Bulk Import', icon: 'upload', href: '/admin-import.html', roles: ['ADMIN'] },
  { label: 'User Management', icon: 'userCog', href: '/admin-users.html', roles: ['ADMIN'] },
  { label: 'System Settings', icon: 'settings', href: '/admin-settings.html', roles: ['ADMIN'] },
];

// One consistent stroke-icon language for the whole sidebar — 18x18, currentColor, so
// each icon inherits the link's own text color and the active-pill's inverted color for
// free, with no separate light/dark icon assets to maintain.
const NAV_ICON_PATHS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  bell: '<path d="M18 16H6l1.4-2.1c.4-.6.6-1.3.6-2V9a6 6 0 0 1 12 0v2.9c0 .7.2 1.4.6 2L18 16z"/><path d="M9.5 19a2.5 2.5 0 0 0 5 0"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1.4"/>',
  plusCircle: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M6 17c0-6 3-6 6-9s3-1 6-1"/>',
  checkShield: '<path d="M12 3l7 3v5.5c0 4.5-3 7-7 8.5-4-1.5-7-4-7-8.5V6l7-3z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
  alertTriangle: '<path d="M12 3.5l8.5 15H3.5L12 3.5z"/><path d="M12 9.5v4M12 16.8v.1"/>',
  barChart: '<path d="M4 20V10M11 20V4M18 20v-7"/>',
  bank: '<path d="M3 10l9-6 9 6"/><path d="M5 10v9M10 10v9M14 10v9M19 10v9M3 21h18"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="8.5" r="2.6"/><path d="M15.5 13.5c2.6.3 4.5 2.2 4.5 5.5"/>',
  idBadge: '<rect x="4" y="4" width="16" height="16" rx="2.5"/><circle cx="9.5" cy="10.5" r="2"/><path d="M6.5 16c0-1.8 1.3-3 3-3s3 1.2 3 3M14 8h4M14 12h4"/>',
  pin: '<path d="M12 21s7-6.3 7-11.5A7 7 0 0 0 5 9.5C5 14.7 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.3"/>',
  book: '<path d="M5 4.5A2.5 2.5 0 0 1 7.5 3H19v16H7.5A2.5 2.5 0 0 0 5 21.5v-17z"/><path d="M19 19H7.5A2.5 2.5 0 0 0 5 21.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 9h18M8 3v4M16 3v4"/>',
  upload: '<path d="M12 16V6M8 10l4-4 4 4"/><path d="M4 17v1.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V17"/>',
  userCog: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c0-3.3 2.7-5.5 6-5.5"/><circle cx="17.5" cy="15.5" r="2.3"/><path d="M17.5 11.8v1.2M17.5 17.8V19M13.8 15.5H15M20 15.5h1.2M14.9 12.9l.9.9M20.1 18.1l-.9-.9M14.9 18.1l.9-.9M20.1 12.9l-.9.9"/>',
  settings: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v2.4M12 18.6V21M21 12h-2.4M5.4 12H3M18.4 5.6l-1.7 1.7M7.3 16.7l-1.7 1.7M18.4 18.4l-1.7-1.7M7.3 7.3 5.6 5.6"/>',
  logout: '<path d="M9 21H5.5A1.5 1.5 0 0 1 4 19.5v-15A1.5 1.5 0 0 1 5.5 3H9"/><path d="M15 16l5-4-5-4M20 12H9"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
};
function navIcon(name) {
  return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${NAV_ICON_PATHS[name] || ''}</svg>`;
}

function currentPath() {
  return window.location.pathname + (window.location.search.includes('stage=') ? window.location.search : '');
}

function initials(name) {
  if (!name) return '?';
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

// Collapsible sidebar: persisted per-browser like the theme choice, so it stays out of the
// way (icons only) across page loads once a reviewer collapses it, rather than resetting
// every time they navigate.
const SIDEBAR_COLLAPSED_KEY = 'sidebarCollapsed';
function isSidebarCollapsed() {
  return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
}
function toggleSidebarCollapse() {
  const collapsed = !isSidebarCollapsed();
  localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(collapsed));
  document.querySelector('.sidebar').classList.toggle('collapsed', collapsed);
}

// Per-section accordion state (e.g. "Approvals"), independent of and layered on top of the
// whole-sidebar collapse above — persisted the same way, keyed per section so each one
// remembers its own open/closed choice.
const NAV_SECTION_COLLAPSED_KEY = 'navSectionCollapsed';
function isNavSectionCollapsed(key, defaultCollapsed) {
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem(NAV_SECTION_COLLAPSED_KEY)) || {}; } catch { stored = {}; }
  return key in stored ? stored[key] : !!defaultCollapsed;
}
function toggleNavSection(key) {
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem(NAV_SECTION_COLLAPSED_KEY)) || {}; } catch { stored = {}; }
  const item = NAV_ITEMS.find((i) => i.key === key);
  const current = key in stored ? stored[key] : !!(item && item.defaultCollapsed);
  stored[key] = !current;
  localStorage.setItem(NAV_SECTION_COLLAPSED_KEY, JSON.stringify(stored));
  const group = document.querySelector(`.nav-section-group[data-key="${key}"]`);
  if (group) group.classList.toggle('collapsed', stored[key]);
}

function renderLayout(pageTitle) {
  requireAuth();
  const user = getCurrentUser();
  if (!user) return null;

  const path = window.location.pathname;
  const search = window.location.search;

  // Sections with a `key` render as a collapsible accordion group (e.g. Approvals); plain
  // sections render as a static label, unchanged from before. A section whose own `roles`
  // check fails is skipped entirely (no header, no group) but its individually-permitted
  // items below it still render flat — matching how role filtering already worked here.
  let navHtml = '';
  let currentGroup = null;
  function flushGroup() {
    if (!currentGroup) return;
    const { key, label, itemsHtml, defaultCollapsed } = currentGroup;
    if (key) {
      const collapsed = isNavSectionCollapsed(key, defaultCollapsed);
      navHtml += `<div class="nav-section-group ${collapsed ? 'collapsed' : ''}" data-key="${key}">` +
        `<button type="button" class="nav-section-toggle" data-key="${key}"><span>${label}</span>${navIcon('chevron')}</button>` +
        `<div class="nav-section-links">${itemsHtml.join('')}</div></div>`;
    } else {
      navHtml += `<div class="nav-section">${label}</div>${itemsHtml.join('')}`;
    }
    currentGroup = null;
  }

  NAV_ITEMS.forEach((item) => {
    if (item.section) {
      flushGroup();
      if (item.roles && !item.roles.some((r) => user.roles.includes(r))) return;
      currentGroup = { key: item.key || null, label: item.section, itemsHtml: [], defaultCollapsed: item.defaultCollapsed };
      return;
    }
    if (!item.roles.some((r) => user.roles.includes(r))) return;
    const hrefPath = item.href.split('?')[0];
    const isActive = path === hrefPath && (item.href.indexOf('?') === -1 || search.includes(item.href.split('?')[1]));
    const linkHtml = `<a class="nav-link ${isActive ? 'active' : ''}" href="${item.href}">${navIcon(item.icon)}<span>${item.label}</span></a>`;
    if (currentGroup) currentGroup.itemsHtml.push(linkHtml);
    else navHtml += linkHtml;
  });
  flushGroup();

  const displayName = user.employee ? user.employee.name : user.email;
  const roleLabel = roleDisplay(user.roles[0]).replace(/_/g, ' ');

  document.body.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar ${isSidebarCollapsed() ? 'collapsed' : ''}">
        <div class="brand"><span class="brand-full">MYFITNESS<small>SALES TEAM Expense Management</small></span><span class="brand-short">MF</span></div>
        <nav>${navHtml}</nav>
        <a class="nav-link" href="#" id="logoutBtn">${navIcon('logout')}<span>Sign out</span></a>
      </aside>
      <div class="main">
        <div class="topbar">
          <div class="left">
            <button class="icon-btn" id="sidebarToggleBtn" title="Toggle menu">${navIcon('menu')}</button>
            <div class="page-title">${pageTitle}</div>
          </div>
          <div class="right">
            <button class="icon-btn" id="themeToggleBtn" title="Toggle dark mode"></button>
            <div class="user-chip">
              <div class="avatar">${initials(displayName)}</div>
              <div>
                <div class="user-name">${displayName}</div>
                <div>${roleLabel}${user.employee ? ' · ' + user.employee.employeeCode : ''}</div>
              </div>
            </div>
          </div>
        </div>
        <div class="content" id="content"></div>
      </div>
    </div>
  `;

  document.getElementById('logoutBtn').addEventListener('click', (e) => {
    e.preventDefault();
    clearSession();
    window.location.href = '/login.html';
  });

  updateThemeToggleIcon();
  document.getElementById('themeToggleBtn').addEventListener('click', toggleTheme);
  document.getElementById('sidebarToggleBtn').addEventListener('click', toggleSidebarCollapse);

  document.querySelectorAll('.nav-section-toggle').forEach((btn) => {
    btn.addEventListener('click', () => toggleNavSection(btn.dataset.key));
  });

  // Picking a destination collapses the ribbon for you — the next page loads already
  // collapsed (isSidebarCollapsed() is read fresh on every renderLayout call), so the
  // content gets the extra room right away instead of the user having to collapse it
  // themselves after every click. The toggle button is still there to reopen it.
  document.querySelectorAll('.sidebar nav a.nav-link').forEach((link) => {
    link.addEventListener('click', () => localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'true'));
  });

  return document.getElementById('content');
}

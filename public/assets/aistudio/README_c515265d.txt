FLYBOOK - Debit & Credit Money Book (PHP + MySQL)

1. Upload all files to your PHP hosting.
2. Open config.php and replace:
   DB_NAME = your database name
   DB_USER = your MySQL username
   DB_PASS = your MySQL password
   DB_HOST: use 127.0.0.1 for most cPanel hosts; if your provider gives a specific MySQL hostname, use that.
   DB_PORT: normally 3306
3. Visit /install.php once.
4. Delete install.php after installation.
5. Open /index.php (login: admin / admin123 by default).

Requirements:
- PHP 7.4+ (PHP 8.x recommended)
- MySQL 5.7+/MariaDB
- PDO MySQL enabled

Features:
- MySQL persistent storage
- Daily Bills (debit/credit CRUD)
- Daily Coins (per member)
- Daily Notes (saved to database)
- Daily Denomination (AED cash count)
- Professional reports (PDF + Excel) — bills, coins, notes, denomination
  Header title: "Daily Report"
- Dashboard totals
- Mobile-friendly elegant UI
- Form stays open after save
- CSRF protection
- Prepared SQL statements

Pages:
- /              Daily Bills
- /coins         Daily Coins
- /notes         Daily Notes
- /denomination  Cash Denomination
- /day-open      Day Open / Close (lock a date so data cannot be changed)
- /reports       Reports & exports

Day Open rules:
- Today is open by default; other dates are closed until opened.
- Closed days: no add / edit / delete on Bills, Coins, Notes, Denomination.
- Open a day from /day-open to allow changes again.
- Bills form includes Date and Time fields.

Exports:
- /pdf           Bills PDF (Daily Report header)
- /pdf-coins     Coins PDF
- /pdf-notes     Notes PDF
- /pdf-denom     Denomination PDF
- /excel-bills   Bills Excel (professional colored .xls, header: Daily Report)
- /excel-coins   Coins Excel
- /excel-notes   Notes Excel
- /excel-denom   Denomination Excel

Report header:
- Title: Daily Report
- Subtitle: report type (Bills / Coins / Notes / Denomination)
- Period box, summary totals, navy table headers
- Debit in red, Credit in green (bills)

Security:
- Configure database credentials outside public access where your host allows.
- Delete install.php after installation.
- Change AUTH_USER / AUTH_PASS in config.php for production.

PWA (Progressive Web App):
- Install on phone: open site in Chrome/Safari → Add to Home Screen
- Install on desktop: Chrome → install icon in address bar
- Works offline for cached assets (login shell + CSS/JS)
- Requires HTTPS (or localhost)

<?php
// ====== Fill in your details here (from MilesWeb cPanel) ======

// Database: create a database and user in cPanel > MySQL Databases
define('DB_DRIVER', 'mysql');           // keep 'mysql' on the hosting
define('DB_HOST', 'localhost');
define('DB_NAME', 'CHANGE_ME_dbname');
define('DB_USER', 'CHANGE_ME_dbuser');
define('DB_PASS', 'CHANGE_ME_dbpass');
define('SQLITE_PATH', __DIR__ . '/data/local.sqlite'); // only for local testing

// SMTP: create a mailbox in cPanel > Email Accounts. While the password is CHANGE_ME, no email is sent.
define('SMTP_HOST', 'mail.rajvimed.co.in');
define('SMTP_PORT', 465);          // 465 = ssl, 587 = tls
define('SMTP_SECURE', 'ssl');      // 'ssl' or 'tls'
define('SMTP_USER', 'noreply@rajvimed.co.in');
define('SMTP_PASS', 'CHANGE_ME_mailpass');
define('SMTP_FROM', 'noreply@rajvimed.co.in');
define('SMTP_FROM_NAME', 'Rajvi Med');
define('NOTIFY_TO', 'staff@rajvimed.co.in'); // new form submissions are emailed here

define('MAX_IMAGE_BYTES', 3 * 1024 * 1024); // 3 MB
define('SESSION_IDLE_SECONDS', 1800);       // auto logout after 30 minutes idle
define('NEW_PRODUCT_DAYS', 7);              // how many days a product shows the "New" tag
define('LOW_STOCK_LIMIT', 10);              // default; can be changed in Staff > Settings

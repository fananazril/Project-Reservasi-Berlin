<?php
// index.php — Router utama Berlin Pool & Bistro API
// Semua request masuk ke sini via .htaccess, lalu diarahkan ke file yang tepat

require_once __DIR__ . '/config/bootstrap.php';

$uri   = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$parts = array_values(array_filter(explode('/', $uri)));

// Cari segmen 'api' lalu ambil route berikutnya
// Contoh: /berlin-api/api/auth/login → route = 'auth'
$apiIndex = array_search('berlin-api', $parts);
$route    = $apiIndex !== false ? ($parts[$apiIndex + 1] ?? '') : '';

// Health check
if ($route === 'health') {
    jsonResponse(['success' => true, 'status' => 'OK']);
}

// Arahkan ke file route yang sesuai
$routeFile = match($route) {
    'auth'         => __DIR__ . '/api/auth/index.php',
    'users'        => __DIR__ . '/api/users/index.php',
    'tables'       => __DIR__ . '/api/tables/index.php',
    'reservations' => __DIR__ . '/api/reservations/index.php',
    default        => null,
};

if ($routeFile && file_exists($routeFile)) {
    require $routeFile;
} else {
    jsonResponse(['success' => false, 'message' => 'Endpoint tidak ditemukan.'], 404);
}

if (($_GET['debug'] ?? '') === '1') {
    $db = getDB();
    $tz = $db->query("SELECT @@session.time_zone, NOW()")->fetch();
    $input = '2026-06-09T20:00:00';
    $dt = new DateTime($input, new DateTimeZone('Asia/Jakarta'));
    jsonResponse([
        'mysql_tz'     => $tz['@@session.time_zone'],
        'mysql_now'    => $tz['NOW()'],
        'php_date'     => date('Y-m-d H:i:s'),
        'php_tz'       => date_default_timezone_get(),
        'input'        => $input,
        'parsed'       => $dt->format('Y-m-d H:i:s'),
        'parsed_tz'    => $dt->getTimezone()->getName(),
    ]);
}
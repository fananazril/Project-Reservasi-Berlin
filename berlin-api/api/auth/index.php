<?php
ini_set('display_errors', 1);
error_reporting(E_ALL);

require_once __DIR__ . '/../../config/bootstrap.php';
require_once __DIR__ . '/../../config/database.php';
require_once __DIR__ . '/../../middleware/auth.php';

$method = $_SERVER['REQUEST_METHOD'];
$uri    = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);

// Ambil action dari URL: /api/auth/login | /api/auth/logout | /api/auth/me
$parts  = array_values(array_filter(explode('/', $uri)));
$action = end($parts); // login | logout | me

// ── Brute-force protection (DB-based, lebih aman di shared hosting) ──
$MAX_ATTEMPTS     = (int)($_ENV['LOGIN_MAX_ATTEMPTS']    ?? 5);
$LOCKOUT_MINUTES  = (int)($_ENV['LOGIN_LOCKOUT_MINUTES'] ?? 15);

function getClientIp(): string{
    return !empty($_SERVER['HTTP_X_FORWARDED_FOR'])
        ? trim(explode(',', $_SERVER['HTTP_X_FORWARDED_FOR'])[0])
        : ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
}

function checkLoginAllowed(PDO $db, string $ip): array {
    global $MAX_ATTEMPTS, $LOCKOUT_MINUTES;

    // Hapus record lama
    $db->prepare("DELETE FROM login_attempts WHERE ip = ? AND window_start < NOW() - INTERVAL ? MINUTE")
       ->execute([$ip, $LOCKOUT_MINUTES]);

    $stmt = $db->prepare("SELECT attempt_count, blocked_until FROM login_attempts WHERE ip = ? LIMIT 1");
    $stmt->execute([$ip]);
    $rec = $stmt->fetch();

    if (!$rec) return ['allowed' => true];

    if ($rec['blocked_until'] && new DateTime($rec['blocked_until']) > new DateTime()) {
        $secsLeft = (new DateTime($rec['blocked_until']))->getTimestamp() - time();
        return ['allowed' => false, 'secsLeft' => $secsLeft];
    }

    return ['allowed' => true];
}

function recordFailedAttempt(PDO $db, string $ip): array {
    global $MAX_ATTEMPTS, $LOCKOUT_MINUTES;

    $stmt = $db->prepare("SELECT id, attempt_count FROM login_attempts WHERE ip = ? LIMIT 1");
    $stmt->execute([$ip]);
    $rec = $stmt->fetch();

    if ($rec) {
        $newCount = $rec['attempt_count'] + 1;
        $blocked  = $newCount >= $MAX_ATTEMPTS
            ? (new DateTime("+{$LOCKOUT_MINUTES} minutes"))->format('Y-m-d H:i:s')
            : null;
        $db->prepare("UPDATE login_attempts SET attempt_count = ?, blocked_until = ? WHERE id = ?")
           ->execute([$newCount, $blocked, $rec['id']]);
        return ['count' => $newCount, 'blockedUntil' => $blocked];
    } else {
        $db->prepare("INSERT INTO login_attempts (ip, attempt_count, window_start) VALUES (?, 1, NOW())")
           ->execute([$ip]);
        return ['count' => 1, 'blockedUntil' => null];
    }
}

function clearAttempts(PDO $db, string $ip): void {
    $db->prepare("DELETE FROM login_attempts WHERE ip = ?")->execute([$ip]);
}

// ═══════════════════════════════════════════════════════════════
// POST /api/auth/login
// ═══════════════════════════════════════════════════════════════
if ($method === 'POST' && $action === 'login') {
    $db   = getDB();
    $body = getBody();
    $ip   = getClientIp();

    $check = checkLoginAllowed($db, $ip);
    if (!$check['allowed']) {
        $minsLeft = ceil($check['secsLeft'] / 60);
        jsonResponse([
            'success'  => false,
            'message'  => "Terlalu banyak percobaan login. Coba lagi dalam {$minsLeft} menit.",
            'secsLeft' => $check['secsLeft'],
            'locked'   => true,
        ], 429);
    }

    $username = trim(strtolower($body['username'] ?? ''));
    $password = $body['password'] ?? '';

    if (!$username || !$password) {
        jsonResponse(['success' => false, 'message' => 'Username dan password wajib diisi.'], 400);
    }

    $stmt = $db->prepare("SELECT id, username, password_hash, name, role FROM users WHERE username = ? AND is_active = 1 LIMIT 1");
    $stmt->execute([$username]);
    $user = $stmt->fetch();

    if (!$user || !password_verify($password, $user['password_hash'])) {
        $rec       = recordFailedAttempt($db, $ip);
        $remaining = max(0, $MAX_ATTEMPTS - $rec['count']);
        $locked    = !empty($rec['blockedUntil']);
        $message   = $locked
            ? "Terlalu banyak percobaan. Akses dikunci {$LOCKOUT_MINUTES} menit."
            : ($remaining > 0 ? "Username atau password salah. Sisa percobaan: {$remaining}." : 'Username atau password salah.');

        jsonResponse([
            'success'   => false,
            'message'   => $message,
            'remaining' => $remaining,
            'locked'    => $locked,
            'secsLeft'  => $locked ? (new DateTime($rec['blockedUntil']))->getTimestamp() - time() : 0,
        ], 401);
    }

    clearAttempts($db, $ip);
    $db->prepare("UPDATE users SET last_login = NOW() WHERE id = ?")->execute([$user['id']]);

    // Buat JWT
    $secret  = $_ENV['JWT_SECRET'] ?? 'secret';
    $expires = (int)($_ENV['JWT_EXPIRES_HOURS'] ?? 8);
    $payload = [
        'id'       => $user['id'],
        'username' => $user['username'],
        'name'     => $user['name'],
        'role'     => $user['role'],
        'exp'      => time() + $expires * 3600,
    ];
    $token = jwtSign($payload, $secret);

    $isProd = ($_ENV['APP_ENV'] ?? 'development') === 'production';
setcookie('berlin_token', $token, [
    'expires'  => time() + $expires * 3600,
    'path'     => '/',
    'secure'   => $isProd,
    'httponly' => true,
    'samesite' => 'None',   
]);
    unset($payload['exp']);
    jsonResponse(['success' => true, 'message' => "Selamat datang, {$user['name']}!", 'user' => $payload]);
}

// ═══════════════════════════════════════════════════════════════
// POST /api/auth/logout
// ═══════════════════════════════════════════════════════════════
if ($method === 'POST' && $action === 'logout') {
    requireAuth();
    $isProd = ($_ENV['APP_ENV'] ?? 'development') === 'production'; // ← definisikan ulang
    setcookie('berlin_token', '', [
        'expires'  => time() - 3600,
        'path'     => '/',
        'secure'   => $isProd,
        'httponly' => true,
        'samesite' => 'None',
    ]);
    jsonResponse(['success' => true, 'message' => 'Logout berhasil.']); // ← tambahkan ini
}

// ═══════════════════════════════════════════════════════════════
// GET /api/auth/me
// ═══════════════════════════════════════════════════════════════
if ($method === 'GET' && $action === 'me') {
    $user = requireAuth();
    unset($user['exp']);
    jsonResponse(['success' => true, 'user' => $user]);
}

jsonResponse(['success' => false, 'message' => 'Endpoint tidak ditemukan.'], 404);

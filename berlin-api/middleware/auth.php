<?php
// middleware/auth.php — JWT auth (pengganti auth.js middleware)
// Menggunakan implementasi JWT murni PHP tanpa library eksternal

function base64urlEncode(string $data): string {
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function base64urlDecode(string $data): string {
    return base64_decode(strtr($data, '-_', '+/') . str_repeat('=', (4 - strlen($data) % 4) % 4));
}

function jwtSign(array $payload, string $secret): string {
    $header    = base64urlEncode(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
    $body      = base64urlEncode(json_encode($payload));
    $signature = base64urlEncode(hash_hmac('sha256', "{$header}.{$body}", $secret, true));
    return "{$header}.{$body}.{$signature}";
}

function jwtVerify(string $token, string $secret): ?array {
    $parts = explode('.', $token);
    if (count($parts) !== 3) return null;

    [$header, $body, $sig] = $parts;
    $expected = base64urlEncode(hash_hmac('sha256', "{$header}.{$body}", $secret, true));

    if (!hash_equals($expected, $sig)) return null;

    $payload = json_decode(base64urlDecode($body), true);
    if (!$payload) return null;

    // Cek exp
    if (isset($payload['exp']) && $payload['exp'] < time()) return null;

    return $payload;
}

/**
 * requireAuth — cek JWT dari cookie berlin_token
 * Return payload user atau kirim 401
 */
function requireAuth(): array {
    $secret = $_ENV['JWT_SECRET'] ?? '';
    $token  = $_COOKIE['berlin_token'] ?? '';

    if (!$token) {
        jsonResponse(['success' => false, 'message' => 'Sesi tidak ditemukan. Silakan login.'], 401);
    }

    $payload = jwtVerify($token, $secret);
    if (!$payload) {
        setcookie('berlin_token', '', time() - 3600, '/', '', true, true);
        jsonResponse(['success' => false, 'message' => 'Sesi tidak valid atau telah berakhir.'], 401);
    }

    return $payload; // ['id', 'username', 'name', 'role']
}

/**
 * requireAdmin — harus admin
 */
function requireAdmin(array $user): void {
    if (($user['role'] ?? '') !== 'admin') {
        jsonResponse(['success' => false, 'message' => 'Akses ditolak. Hanya admin.'], 403);
    }
}

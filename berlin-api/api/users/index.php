<?php
// api/users/index.php — Manajemen akun kasir/admin (pengganti routes/users.js)
require_once __DIR__ . '/../../config/bootstrap.php';
require_once __DIR__ . '/../../config/database.php';
require_once __DIR__ . '/../../middleware/auth.php';

$method = $_SERVER['REQUEST_METHOD'];
$uri    = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$parts  = array_values(array_filter(explode('/', $uri)));

// Cek ID di URL: /api/users/3
$targetId = null;
foreach ($parts as $i => $p) {
    if ($p === 'users' && isset($parts[$i + 1]) && is_numeric($parts[$i + 1])) {
        $targetId = (int)$parts[$i + 1];
        break;
    }
}

// Semua route wajib login + admin
$authUser = requireAuth();
requireAdmin($authUser);

$db = getDB();

// ═══════════════════════════════════════════════════════════════
// GET /api/users — daftar semua akun
// ═══════════════════════════════════════════════════════════════
if ($method === 'GET') {
    $stmt = $db->query(
        "SELECT id, username, name, role, is_active, last_login, created_at
           FROM users ORDER BY role DESC, name ASC"
    );
    jsonResponse(['success' => true, 'users' => $stmt->fetchAll()]);
}

// ═══════════════════════════════════════════════════════════════
// POST /api/users — tambah akun baru
// ═══════════════════════════════════════════════════════════════
if ($method === 'POST') {
    $body     = getBody();
    $username = trim($body['username'] ?? '');
    $password = $body['password'] ?? '';
    $name     = trim($body['name'] ?? '');
    $role     = $body['role'] ?? '';

    if (!$username || !$password || !$name) {
        jsonResponse(['success' => false, 'message' => 'Username, password, dan nama wajib diisi.'], 400);
    }
    if (strlen($password) < 6) {
        jsonResponse(['success' => false, 'message' => 'Password minimal 6 karakter.'], 400);
    }
    if (!in_array($role, ['kasir', 'admin'])) {
        jsonResponse(['success' => false, 'message' => 'Role hanya boleh kasir.'], 400);
    }
    if ($role === 'admin') {
        jsonResponse(['success' => false, 'message' => 'Admin tidak dapat membuat akun admin lain.'], 403);
    }

    $hash = password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);
    try {
        $db->prepare("INSERT INTO users (username, password_hash, name, role) VALUES (?, ?, ?, ?)")
           ->execute([strtolower($username), $hash, $name, $role]);
        jsonResponse(['success' => true, 'message' => "Akun {$name} berhasil ditambahkan."]);
    } catch (PDOException $e) {
        if ($e->getCode() === '23000') {
            jsonResponse(['success' => false, 'message' => 'Username sudah digunakan.'], 409);
        }
        throw $e;
    }
}

// ═══════════════════════════════════════════════════════════════
// PATCH /api/users/:id — edit nama, role, atau password
// ═══════════════════════════════════════════════════════════════
if ($method === 'PATCH' && $targetId) {
    $body = getBody();
    $name = trim($body['name'] ?? '');
    $role = $body['role'] ?? null;
    $pass = $body['password'] ?? null;

    if ($targetId === $authUser['id'] && $role && $role !== 'admin') {
        jsonResponse(['success' => false, 'message' => 'Admin tidak bisa mengubah role diri sendiri.'], 400);
    }
    if ($role && !in_array($role, ['kasir', 'admin'])) {
        jsonResponse(['success' => false, 'message' => 'Role tidak valid.'], 400);
    }

    $fields = [];
    $params = [];

    if ($name)  { $fields[] = 'name = ?';          $params[] = $name; }
    if ($role)  { $fields[] = 'role = ?';           $params[] = $role; }
    if ($pass) {
        if (strlen($pass) < 6) {
            jsonResponse(['success' => false, 'message' => 'Password minimal 6 karakter.'], 400);
        }
        $fields[] = 'password_hash = ?';
        $params[] = password_hash($pass, PASSWORD_BCRYPT, ['cost' => 12]);
    }

    if (empty($fields)) {
        jsonResponse(['success' => false, 'message' => 'Tidak ada data yang diubah.'], 400);
    }

    $params[] = $targetId;
    $stmt     = $db->prepare("UPDATE users SET " . implode(', ', $fields) . " WHERE id = ?");
    $stmt->execute($params);

    if ($stmt->rowCount() === 0) {
        jsonResponse(['success' => false, 'message' => 'User tidak ditemukan.'], 404);
    }

    jsonResponse(['success' => true, 'message' => 'Data user berhasil diupdate.']);
}

// ═══════════════════════════════════════════════════════════════
// DELETE /api/users/:id — soft delete (nonaktifkan)
// ═══════════════════════════════════════════════════════════════
if ($method === 'DELETE' && $targetId) {
    if ($targetId === $authUser['id']) {
        jsonResponse(['success' => false, 'message' => 'Tidak bisa menghapus akun sendiri.'], 400);
    }

    $stmt = $db->prepare("UPDATE users SET is_active = 0 WHERE id = ?");
    $stmt->execute([$targetId]);

    if ($stmt->rowCount() === 0) {
        jsonResponse(['success' => false, 'message' => 'User tidak ditemukan.'], 404);
    }

    jsonResponse(['success' => true, 'message' => 'Akun berhasil dinonaktifkan.']);
}

jsonResponse(['success' => false, 'message' => 'Endpoint tidak ditemukan.'], 404);

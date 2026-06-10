<?php
// api/tables/index.php — Manajemen meja (pengganti routes/tables.js)
require_once __DIR__ . '/../../config/bootstrap.php';
require_once __DIR__ . '/../../config/database.php';
require_once __DIR__ . '/../../middleware/auth.php';

$method = $_SERVER['REQUEST_METHOD'];
$uri    = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$parts  = array_values(array_filter(explode('/', $uri)));

// Cek apakah ada ID di URL: /api/tables/5
$tableId = null;
foreach ($parts as $i => $p) {
    if ($p === 'tables' && isset($parts[$i + 1]) && is_numeric($parts[$i + 1])) {
        $tableId = (int)$parts[$i + 1];
        break;
    }
}

$db = getDB();

// ═══════════════════════════════════════════════════════════════
// GET /api/tables — status semua meja (publik)
// ═══════════════════════════════════════════════════════════════
if ($method === 'GET' && !$tableId) {
    $stmt = $db->query("SELECT id, label, brand, floor, status, updated_at FROM tables ORDER BY floor, id");
    $tables = $stmt->fetchAll();
    jsonResponse(['success' => true, 'tables' => $tables]);
}

// ═══════════════════════════════════════════════════════════════
// PATCH /api/tables/:id — ubah status meja (kasir)
// ═══════════════════════════════════════════════════════════════
if ($method === 'PATCH' && $tableId) {
    $user = requireAuth();
    $body = getBody();

    $validStatus = ['available', 'pending', 'occupied', 'maintenance'];
    $status      = $body['status'] ?? '';

    if (!$status || !in_array($status, $validStatus)) {
        jsonResponse([
            'success' => false,
            'message' => 'Status tidak valid. Pilih: ' . implode(', ', $validStatus) . '.',
        ], 400);
    }

    $stmt = $db->prepare("UPDATE tables SET status = ?, updated_by = ? WHERE id = ?");
    $stmt->execute([$status, $user['id'], $tableId]);

    if ($stmt->rowCount() === 0) {
        jsonResponse(['success' => false, 'message' => 'Meja tidak ditemukan.'], 404);
    }

    jsonResponse(['success' => true, 'message' => "Status meja #{$tableId} diubah ke \"{$status}\"."]);
}

jsonResponse(['success' => false, 'message' => 'Endpoint tidak ditemukan.'], 404);

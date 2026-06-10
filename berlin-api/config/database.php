<?php
// config/database.php — MySQL connection (pengganti pool.js)

function getDB(): PDO {
    static $pdo = null;
    if ($pdo !== null) return $pdo;

    $host = $_ENV['DB_HOST']     ?? 'localhost';
    $port = $_ENV['DB_PORT']     ?? '3306';
    $name = $_ENV['DB_NAME']     ?? 'u220741869_berlin_pool';
    $user = $_ENV['DB_USER']     ?? 'u220741869_fanaberlin';
    $pass = $_ENV['DB_PASSWORD'] ?? 'Berlin2024sejati';

    $dsn = "mysql:host={$host};port={$port};dbname={$name};charset=utf8mb4";
    $options = [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
        PDO::MYSQL_ATTR_INIT_COMMAND => "SET time_zone = '+07:00'",
    ];

    try {
    $pdo = new PDO($dsn, $user, $pass, $options);
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode([
        'success' => false, 
        'message' => 'Koneksi database gagal.',
        'debug'   => $e->getMessage() // ← tambah baris ini
     ]);
        error_log('[DB] Gagal konek: ' . $e->getMessage());
     exit;
    }
    

    return $pdo;
}

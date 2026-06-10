<?php

ini_set('display_errors', 0);
error_reporting(0);

require_once __DIR__ . '/../../config/bootstrap.php';
require_once __DIR__ . '/../../config/database.php';
require_once __DIR__ . '/../../middleware/auth.php';
require_once __DIR__ . '/../../services/fonnte.php';

$method = $_SERVER['REQUEST_METHOD'];
$uri    = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$parts  = array_values(array_filter(explode('/', $uri)));

$action   = null;
$resId    = null;
foreach ($parts as $i => $p) {
    if ($p === 'reservations' && isset($parts[$i + 1])) {
        $next = $parts[$i + 1];
        if (is_numeric($next)) $resId  = (int)$next;
        else                   $action = $next;
        break;
    }
}

$WALKIN_BUFFER_HOURS = (float)($_ENV['WALKIN_BUFFER_HOURS'] ?? 3);
$db = getDB();
$db->exec("SET time_zone = '+07:00'");

// ── Helper: generate booking ref ─────────────────────────────
function genRef(): string {
    $ts  = date('Ymd');
    $uid = strtoupper(bin2hex(random_bytes(3)));
    return "BPB-{$ts}-{$uid}";
}

// ── Helper: validasi jam operasional (12:00–23:00 WIB) ───────
function isValidBookingHour(string $datetime): bool {
    $dt   = new DateTime($datetime, new DateTimeZone('Asia/Jakarta'));
    $hour = (int)$dt->format('G');
    return $hour >= 12 && $hour < 23;
}

// ── Helper: cek rate limit per nomor WA ──────────────────────
function checkWaLimit(PDO $db, string $waNumber): array {
    $max = (int)($_ENV['BOOKING_MAX_PER_WA'] ?? 2);

    $db->prepare("DELETE FROM rate_limits WHERE identifier = ? AND identifier_type = 'wa' AND window_start < NOW() - INTERVAL 24 HOUR")
       ->execute([$waNumber]);

    $stmt = $db->prepare("SELECT id, attempt_count, blocked_until FROM rate_limits WHERE identifier = ? AND identifier_type = 'wa' LIMIT 1");
    $stmt->execute([$waNumber]);
    $rec = $stmt->fetch();

    if ($rec) {
        if ($rec['blocked_until'] && new DateTime($rec['blocked_until']) > new DateTime()) {
            return ['ok' => false, 'message' => 'Nomor WA ini diblokir sementara. Hubungi admin.'];
        }
        if ($rec['attempt_count'] >= $max) {
            $db->prepare("UPDATE rate_limits SET blocked_until = NOW() + INTERVAL 24 HOUR WHERE id = ?")
               ->execute([$rec['id']]);
            return ['ok' => false, 'message' => "Batas {$max} booking per hari untuk nomor ini sudah tercapai."];
        }
        $db->prepare("UPDATE rate_limits SET attempt_count = attempt_count + 1 WHERE id = ?")
           ->execute([$rec['id']]);
    } else {
        $db->prepare("INSERT INTO rate_limits (identifier, identifier_type) VALUES (?, 'wa')")
           ->execute([$waNumber]);
    }
    return ['ok' => true];
}

// ── Helper: cek konflik waktu ─────────────────────────────────
function checkConflict(PDO $db, int $tableId, string $startTime, ?string $endTime, ?int $excludeId = null): array {
    global $WALKIN_BUFFER_HOURS;
    $effEnd = $endTime ?: date('Y-m-d H:i:s', strtotime($startTime) + 12 * 3600);

    $sql = "SELECT id, booking_ref FROM reservations
             WHERE table_id = ?
               AND status IN ('pending','confirmed','active')
               AND is_walkin = 0
               AND start_time < ?
               AND (end_time IS NULL OR end_time > ?)";
    $p = [$tableId, $effEnd, $startTime];

    if ($excludeId) { $sql .= ' AND id != ?'; $p[] = $excludeId; }

    $sql .= " UNION
             SELECT id, booking_ref FROM reservations
              WHERE table_id = ?
                AND status IN ('confirmed','active')
                AND is_walkin = 1
                AND end_time IS NULL
                AND start_time < DATE_ADD(NOW(), INTERVAL ? HOUR)
                AND ? < DATE_ADD(start_time, INTERVAL ? HOUR)";
    $p = array_merge($p, [$tableId, $WALKIN_BUFFER_HOURS, $startTime, $WALKIN_BUFFER_HOURS]);

    if ($excludeId) { $sql .= ' AND id != ?'; $p[] = $excludeId; }

    $stmt = $db->prepare($sql);
    $stmt->execute($p);
    return $stmt->fetchAll();
}

// ── Helper: rate limit per IP (DB-based) ─────────────────────
function checkIpBookingLimit(PDO $db, string $ip): bool {
    $max    = (int)($_ENV['BOOKING_IP_LIMIT'] ?? 3);
    $window = 10; // menit

    $db->prepare("DELETE FROM ip_booking_limits WHERE ip = ? AND window_start < NOW() - INTERVAL ? MINUTE")
       ->execute([$ip, $window]);

    $stmt = $db->prepare("SELECT id, attempt_count FROM ip_booking_limits WHERE ip = ? LIMIT 1");
    $stmt->execute([$ip]);
    $rec = $stmt->fetch();

    if ($rec) {
        if ($rec['attempt_count'] >= $max) return false;
        $db->prepare("UPDATE ip_booking_limits SET attempt_count = attempt_count + 1 WHERE id = ?")
           ->execute([$rec['id']]);
    } else {
        $db->prepare("INSERT INTO ip_booking_limits (ip, attempt_count, window_start) VALUES (?, 1, NOW())")
           ->execute([$ip]);
    }
    return true;
}

// ═══════════════════════════════════════════════════════════════
// GET /api/reservations/availability
// ═══════════════════════════════════════════════════════════════
if ($method === 'GET' && $action === 'availability') {
    $datetime = $_GET['datetime'] ?? null;
    $duration = (float)($_GET['duration'] ?? 2);
    $now      = new DateTime('now', new DateTimeZone('Asia/Jakarta'));

    $tables   = $db->query("SELECT id, label, brand, floor, status FROM tables ORDER BY id")->fetchAll();

    $stmt = $db->query(
        "SELECT table_id, booking_ref, guest_name, start_time, end_time, duration_hours, is_walkin, status
           FROM reservations
          WHERE status IN ('pending','confirmed','active')
            AND (
              DATE(start_time) = CURDATE()
              OR (is_walkin = 1 AND end_time IS NULL AND DATE(start_time) <= CURDATE())
            )
          ORDER BY start_time ASC"
    );
    $bookings = $stmt->fetchAll();

    // Group per meja
    $byTable = [];
    foreach ($bookings as $b) {
        $byTable[$b['table_id']][] = $b;
    }

    // Slot filter mode
    $bookedBySlot = null;
    if ($datetime) {
        $startDt = new DateTime($startTime, new DateTimeZone('Asia/Jakarta'));
        if (!$startDt) {
            jsonResponse(['success' => false, 'message' => 'Format datetime tidak valid.'], 400);
        }
        $endDt        = (clone $startDt)->modify("+{$duration} hours");
        $walkinCutoff = (clone $now)->modify("+{$WALKIN_BUFFER_HOURS} hours");
        $bookedBySlot = [];

        foreach ($bookings as $b) {
            $bStart = new DateTime($b['start_time']);
            $bEnd   = $b['end_time'] ? new DateTime($b['end_time']) : null;

            if ($b['is_walkin'] && !$bEnd) {
                if ($bStart < $walkinCutoff && $startDt < $walkinCutoff) {
                    $bookedBySlot[$b['table_id']] = true;
                }
            } else {
                $effEnd = $bEnd ?? (clone $bStart)->modify('+12 hours');
                if ($bStart < $endDt && $effEnd > $startDt) {
                    $bookedBySlot[$b['table_id']] = true;
                }
            }
        }
    }

    $result = [];
    foreach ($tables as $t) {
        $slots   = $byTable[$t['id']] ?? [];
        $isMaint = $t['status'] === 'maintenance';

        $slotSummary = [];
        foreach ($slots as $b) {
            if ($b['is_walkin'] && !$b['end_time']) {
                $slotSummary[] = ['label' => 'Sedang main (walk-in)', 'walkin' => true];
            } else {
                $tz = new DateTimeZone('Asia/Jakarta');
                $s  = (new DateTime($b['start_time'], $tz))->format('H:i');
                $e  = $b['end_time'] ? (new DateTime($b['end_time'], $tz))->format('H:i') : '–';
                $slotSummary[] = ['label' => "{$s}–{$e}", 'walkin' => false];
            }
        }

        // Jam bebas berikutnya
        $nextFree = null;
        $endTimes = array_filter(array_map(fn($b) => $b['end_time'] ? strtotime($b['end_time']) : null, $slots));
        if ($endTimes) {
            $nextFree = (new DateTime('@' . max($endTimes)))->setTimezone(new DateTimeZone('Asia/Jakarta'))->format('H:i');
        }

        // Tentukan available
        if ($isMaint) {
            $available = false;
        } elseif ($bookedBySlot !== null) {
            $available = !isset($bookedBySlot[$t['id']]);
        } else {
            $hasActiveNow = false;
            foreach ($slots as $b) {
                if ($b['is_walkin'] && !$b['end_time']) { $hasActiveNow = true; break; }
                $bStart = new DateTime($b['start_time']);
                $bEnd   = $b['end_time'] ? new DateTime($b['end_time']) : null;
                if ($bStart <= $now && (!$bEnd || $bEnd > $now)) { $hasActiveNow = true; break; }
            }
            $available = !$hasActiveNow;
        }

        $result[] = [
            'id'          => $t['id'],
            'label'       => $t['label'],
            'brand'       => $t['brand'],
            'floor'       => $t['floor'],
            'available'   => $available,
            'maintenance' => $isMaint,
            'slots'       => $slotSummary,
            'nextFree'    => $nextFree,
        ];
    }

    jsonResponse(['success' => true, 'tables' => $result]);
}

// ═══════════════════════════════════════════════════════════════
// GET /api/reservations — daftar booking (kasir & admin)
// ═══════════════════════════════════════════════════════════════
if ($method === 'GET' && !$action && !$resId) {
    requireAuth();

    $status  = $_GET['status']  ?? null;
    $date    = $_GET['date']    ?? null;
    $tableId = isset($_GET['tableId']) ? (int)$_GET['tableId'] : null;

    $sql = "SELECT r.id, r.booking_ref, r.guest_name, r.wa_number,
                   r.table_id, t.label AS table_label, t.brand, t.floor,
                   r.player_count, r.start_time, r.duration_hours, r.end_time,
                   r.notes, r.status, r.source, r.confirmed_at,
                   r.created_at, r.updated_at,
                   uc.name AS created_by_name,
                   uk.name AS confirmed_by_name
              FROM reservations r
              JOIN tables t ON r.table_id = t.id
              LEFT JOIN users uc ON r.created_by  = uc.id
              LEFT JOIN users uk ON r.confirmed_by = uk.id
             WHERE 1=1";
    $p = [];

    if ($status)  { $sql .= ' AND r.status = ?';           $p[] = $status; }
    if ($tableId) { $sql .= ' AND r.table_id = ?';         $p[] = $tableId; }
    if ($date)    { $sql .= ' AND DATE(r.start_time) = ?'; $p[] = $date; }

    $sql .= ' ORDER BY r.created_at DESC LIMIT 300';

    $stmt = $db->prepare($sql);
    $stmt->execute($p);
    jsonResponse(['success' => true, 'reservations' => $stmt->fetchAll()]);
}

// ═══════════════════════════════════════════════════════════════
// GET /api/reservations/history
// ═══════════════════════════════════════════════════════════════
if ($method === 'GET' && $action === 'history') {
    requireAuth();

    $stmt = $db->query(
        "SELECT r.booking_ref, r.guest_name,
                t.label AS table_label, t.floor,
                r.start_time, r.duration_hours, r.status
           FROM reservations r
           JOIN tables t ON r.table_id = t.id
          WHERE DATE(r.created_at) = CURDATE()
            AND r.status IN ('confirmed','cancelled','expired','done')
          ORDER BY r.created_at DESC
          LIMIT 100"
    );
    jsonResponse(['success' => true, 'history' => $stmt->fetchAll()]);
}

// ═══════════════════════════════════════════════════════════════
// POST /api/reservations — booking baru dari pelanggan (publik)
// ═══════════════════════════════════════════════════════════════
if ($method === 'POST' && !$action) {
    $ip = $_SERVER['HTTP_X_FORWARDED_FOR']
        ? explode(',', $_SERVER['HTTP_X_FORWARDED_FOR'])[0]
        : ($_SERVER['REMOTE_ADDR'] ?? 'unknown');

    if (!checkIpBookingLimit($db, $ip)) {
        jsonResponse(['success' => false, 'message' => 'Terlalu banyak request. Coba lagi dalam 10 menit.'], 429);
    }

    $body       = getBody();
    $guestName  = trim($body['guestName']     ?? '');
    $waNumber   = $body['waNumber']            ?? '';
    $tableId    = (int)($body['tableId']       ?? 0);
    $playerCount= (int)($body['playerCount']   ?? 2);
    $startTime  = $body['startTime']           ?? '';
    $durHours   = $body['durationHours']       ?? null;
    $notes      = trim($body['notes']          ?? '');

    if (!$guestName || !$waNumber || !$tableId || !$startTime) {
        jsonResponse(['success' => false, 'message' => 'Data tidak lengkap.'], 400);
    }

    $cleanWa = preg_replace('/\D/', '', (string)$waNumber);
    if (strlen($cleanWa) < 8 || strlen($cleanWa) > 15) {
        jsonResponse(['success' => false, 'message' => 'Nomor WhatsApp tidak valid.'], 400);
    }

    $startDt = new DateTime($startTime);
    if (!$startDt) {
        jsonResponse(['success' => false, 'message' => 'Format waktu tidak valid.'], 400);
    }

    // Minimal 30 menit dari sekarang
    $minTime = new DateTime('+29 minutes');
    if ($startDt < $minTime) {
        jsonResponse(['success' => false, 'message' => 'Waktu booking minimal 30 menit dari sekarang.'], 400);
    }

    if (!isValidBookingHour($startTime)) {
        jsonResponse(['success' => false, 'message' => 'Booking hanya tersedia pada jam 12:00 – 23:00 WIB.'], 400);
    }

    $startStr = $startDt->format('Y-m-d H:i:s');
    $endStr   = $durHours
        ? (clone $startDt)->modify("+{$durHours} hours")->format('Y-m-d H:i:s')
        : null;

    // Gunakan transaksi
    $db->beginTransaction();
    try {
        // 1. Cek rate limit WA
        $waCheck = checkWaLimit($db, $cleanWa);
        if (!$waCheck['ok']) {
            $db->rollBack();
            jsonResponse(['success' => false, 'message' => $waCheck['message']], 429);
        }

        // 2. Cek & lock meja
        $stmt = $db->prepare('SELECT * FROM tables WHERE id = ? LIMIT 1 FOR UPDATE');
        $stmt->execute([$tableId]);
        $table = $stmt->fetch();

        if (!$table) {
            $db->rollBack();
            jsonResponse(['success' => false, 'message' => 'Meja tidak ditemukan.'], 404);
        }
        if (in_array($table['status'], ['occupied', 'maintenance'])) {
            $db->rollBack();
            jsonResponse(['success' => false, 'message' => 'Meja sudah tidak tersedia.'], 409);
        }

        // 3. Cek konflik waktu
        $conflicts = checkConflict($db, $tableId, $startStr, $endStr);
        if ($conflicts) {
            $db->rollBack();
            jsonResponse([
                'success' => false,
                'message' => "Meja sudah dibooking pada waktu tersebut ({$conflicts[0]['booking_ref']}).",
            ], 409);
        }

        // 4. Insert reservasi
        $ref = genRef();
        $db->prepare(
            "INSERT INTO reservations
              (booking_ref, guest_name, wa_number, table_id, player_count,
               start_time, duration_hours, end_time, notes, source, client_ip)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'web', ?)"
        )->execute([$ref, $guestName, $cleanWa, $tableId, $playerCount,
                    $startStr, $durHours ?: null, $endStr, $notes ?: null, $ip]);

        // 5. Update status meja ke pending
        $db->prepare("UPDATE tables SET status = 'pending', updated_by = NULL WHERE id = ?")
           ->execute([$tableId]);

        $db->commit();

        // Kirim notif ke kasir (async-ish — fire and forget)
        $tableLabel = "{$table['label']} — {$table['brand']} (Lantai {$table['floor']})";
        notifyKasir([
            'booking_ref'    => $ref,
            'guest_name'     => $guestName,
            'wa_number'      => $cleanWa,
            'table_label'    => $tableLabel,
            'start_time'     => $startStr,
            'duration_hours' => $durHours,
            'notes'          => $notes,
        ]);

        jsonResponse([
            'success'    => true,
            'message'    => 'Booking dikirim! Menunggu konfirmasi kasir (maks. 30 menit).',
            'bookingRef' => $ref,
        ]);

    } catch (Exception $e) {
        $db->rollBack();
        error_log('[Res] POST error: ' . $e->getMessage());
        jsonResponse(['success' => false, 'message' => 'Kesalahan server.'], 500);
    }
}

// ═══════════════════════════════════════════════════════════════
// POST /api/reservations/manual — booking oleh kasir
// ═══════════════════════════════════════════════════════════════
if ($method === 'POST' && $action === 'manual') {
    $user = requireAuth();
    $body = getBody();

    $guestName   = trim($body['guestName']     ?? '');
    $waNumber    = $body['waNumber']            ?? '';
    $tableId     = (int)($body['tableId']       ?? 0);
    $playerCount = (int)($body['playerCount']   ?? 2);
    $startTime   = $body['startTime']           ?? '';
    $durHours    = $body['durationHours']       ?? null;
    $notes       = trim($body['notes']          ?? '');
    $isWalkin    = !empty($body['isWalkin']) ? 1 : 0;
    $source      = $body['source']              ?? '';

    if (!$guestName || !$waNumber || !$tableId || !$startTime) {
        jsonResponse(['success' => false, 'message' => 'Data tidak lengkap.'], 400);
    }

    $cleanWa    = preg_replace('/\D/', '', (string)$waNumber);
    $startDt    = new DateTime($startTime);
    error_log('[DEBUG] startTime input: ' . $startTime);
    error_log('[DEBUG] startStr saved: ' . $startDt->format('Y-m-d H:i:s'));
    $startStr   = $startDt->format('Y-m-d H:i:s');
    $validSrc   = ['web','whatsapp','instagram','walkin','telepon'];
    $bookSrc    = $isWalkin ? 'walkin' : (in_array($source, $validSrc) ? $source : 'kasir');
    $endStr     = (!$isWalkin && $durHours)
        ? (clone $startDt)->modify("+{$durHours} hours")->format('Y-m-d H:i:s')
        : null;

    if (!isValidBookingHour($startStr)) {
        jsonResponse(['success' => false, 'message' => 'Booking hanya tersedia pada jam 12:00 – 23:00 WIB.'], 400);
    }

    $stmt = $db->prepare('SELECT * FROM tables WHERE id = ? LIMIT 1');
    $stmt->execute([$tableId]);
    $table = $stmt->fetch();
    if (!$table) jsonResponse(['success' => false, 'message' => 'Meja tidak ditemukan.'], 404);

    $conflicts = checkConflict($db, $tableId, $startStr, $endStr);
    if ($conflicts) {
        jsonResponse(['success' => false, 'message' => "Konflik dengan booking {$conflicts[0]['booking_ref']}."], 409);
    }

    $ref = genRef();
    $db->prepare(
        "INSERT INTO reservations
          (booking_ref, guest_name, wa_number, table_id, player_count,
           start_time, duration_hours, end_time, is_walkin, notes,
           status, source, created_by, confirmed_by, confirmed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, NOW())"
    )->execute([
        $ref, $guestName, $cleanWa, $tableId, $playerCount,
        $startStr, $isWalkin ? null : ($durHours ?: null), $endStr, $isWalkin,
        $notes ?: null, $bookSrc, $user['id'], $user['id']
    ]);

    if (!$isWalkin) {
        $tableLabel = "{$table['label']} — {$table['brand']} (Lantai {$table['floor']})";
        notifyPelanggan([
            'booking_ref'    => $ref,
            'guest_name'     => $guestName,
            'wa_number'      => $cleanWa,
            'table_label'    => $tableLabel,
            'start_time'     => $startStr,
            'duration_hours' => $durHours,
        ]);
    }

    jsonResponse([
        'success'    => true,
        'message'    => $isWalkin ? 'Walk-in berhasil dicatat.' : 'Reservasi manual berhasil.',
        'bookingRef' => $ref,
    ]);
}

// ═══════════════════════════════════════════════════════════════
// PATCH /api/reservations/:id — update status booking
// ═══════════════════════════════════════════════════════════════
if ($method === 'PATCH' && $resId) {
    $user  = requireAuth();
    $body  = getBody();
    $status = $body['status'] ?? null;
    $notes  = $body['notes']  ?? null;
    $alasan = $body['alasan'] ?? 'lainnya';

    $validStatus = ['pending','confirmed','active','done','cancelled','expired'];
    $validAlasan = ['spam','data_invalid','meja_error','lainnya'];

    if ($status && !in_array($status, $validStatus)) {
        jsonResponse(['success' => false, 'message' => 'Status tidak valid.'], 400);
    }

    $stmt = $db->prepare(
        "SELECT r.*, t.label AS table_label, t.brand, t.floor
           FROM reservations r
           JOIN tables t ON r.table_id = t.id
          WHERE r.id = ? LIMIT 1"
    );
    $stmt->execute([$resId]);
    $booking = $stmt->fetch();
    if (!$booking) jsonResponse(['success' => false, 'message' => 'Booking tidak ditemukan.'], 404);

    $fields = [];
    $params = [];

    if ($status) {
        $fields[] = 'status = ?'; $params[] = $status;
        if ($status === 'confirmed') {
            $fields[] = 'confirmed_by = ?';
            $fields[] = 'confirmed_at = NOW()';
            $params[] = $user['id'];
        }
    }
    if ($notes !== null) { $fields[] = 'notes = ?'; $params[] = $notes; }

    if (empty($fields)) {
        jsonResponse(['success' => false, 'message' => 'Tidak ada perubahan.'], 400);
    }

    $params[] = $resId;
    $db->prepare("UPDATE reservations SET " . implode(', ', $fields) . " WHERE id = ?")
       ->execute($params);

    $tableLabel = "{$booking['table_label']} — {$booking['brand']} (Lantai {$booking['floor']})";
    $bookingData = [
        'booking_ref'    => $booking['booking_ref'],
        'guest_name'     => $booking['guest_name'],
        'wa_number'      => $booking['wa_number'],
        'table_label'    => $tableLabel,
        'start_time'     => $booking['start_time'],
        'duration_hours' => $booking['duration_hours'],
    ];

    if ($status === 'confirmed') {
        notifyPelanggan($bookingData);
    }

    if (in_array($status, ['cancelled', 'done', 'expired'])) {
        $waNum = preg_replace('/\D/', '', (string)$booking['wa_number']);
        if (preg_match('/^62[0-9]{8,13}$/', $waNum)) {
            notifyTolak($bookingData, in_array($alasan, $validAlasan) ? $alasan : 'lainnya');
        }
    }

    jsonResponse(['success' => true, 'message' => 'Booking diupdate.']);
}

jsonResponse(['success' => false, 'message' => 'Endpoint tidak ditemukan.'], 404);

<?php
// services/fonnte.php — WhatsApp via Fonnte API

function formatWIB(string $dateInput): string {
    $dayNames = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
    $monNames = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Ags','Sep','Okt','Nov','Des'];

    $dt  = new DateTime($dateInput, new DateTimeZone('UTC'));
    $wib = clone $dt;
    $wib->setTimezone(new DateTimeZone('Asia/Jakarta'));

    $dow = (int)$wib->format('w');
    $mon = (int)$wib->format('n') - 1;

    return sprintf(
        '%s, %d %s %s · %s WIB',
        $dayNames[$dow],
        (int)$wib->format('j'),
        $monNames[$mon],
        $wib->format('Y'),
        $wib->format('H:i')
    );
}

function sendWA(string $target, string $message): array {
    $token = $_ENV['FONNTE_TOKEN'] ?? '';

    if (!$token) {
        error_log('[Fonnte] Token belum dikonfigurasi.');
        return ['ok' => false];
    }

    $appEnv = $_ENV['APP_ENV'] ?? 'development';
    if ($appEnv === 'development') {
        error_log("[Fonnte] SKIP (development) → target: {$target}");
        return ['ok' => true, 'skipped' => true];
    }

    $ch = curl_init('https://api.fonnte.com/send');
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER     => ["Authorization: {$token}"],
        CURLOPT_POSTFIELDS     => http_build_query([
            'target'  => $target,
            'message' => $message,
            'delay'   => '2',
            'typing'  => 'false',
        ]),
    ]);

    $resp = curl_exec($ch);
    $err  = curl_error($ch);
    curl_close($ch);

    if ($err) {
        error_log("[Fonnte] cURL error: {$err}");
        return ['ok' => false, 'error' => $err];
    }

    $data = json_decode($resp, true);
    error_log('[FONNTE RESPONSE] ' . json_encode($data));

    if (($data['status'] ?? false) === true) {
        error_log("[Fonnte] ✓ Pesan terkirim ke {$target}");
        return ['ok' => true, 'data' => $data];
    }

    error_log("[Fonnte] ✗ Gagal kirim ke {$target}: " . json_encode($data));
    return ['ok' => false, 'error' => $data['reason'] ?? 'Unknown error'];
}

function notifyKasir(array $booking): array {
    $target = $_ENV['FONNTE_KASIR_GROUP'] ?? '';
    if (!$target) {
        error_log('[Fonnte] Nomor kasir belum dikonfigurasi.');
        return ['ok' => false];
    }

    $timeStr   = formatWIB($booking['start_time']);
    $durHours  = $booking['duration_hours'] ?? null;
    $durasiStr = (!$durHours || $durHours >= 5) ? 'Loss Table' : "{$durHours} Jam";

    $lines = [
        '🎱 *BOOKING BARU — Berlin Pool & Bistro*',
        '━━━━━━━━━━━━━━━━━━━━',
        "📋 Ref     : #{$booking['booking_ref']}",
        "👤 Nama    : {$booking['guest_name']}",
        "📱 WA      : +{$booking['wa_number']}",
        "🎯 Meja    : {$booking['table_label']}",
        "🕐 Waktu   : {$timeStr}",
        "⏳ Durasi  : {$durasiStr}",
    ];
    if (!empty($booking['notes'])) {
        $lines[] = "📝 Catatan : {$booking['notes']}";
    }
    $lines[] = '━━━━━━━━━━━━━━━━━━━━';
    $lines[] = '⚠️ Harap konfirmasi melalui *Dashboard Kasir*.';

    return sendWA($target, implode("\n", $lines));
}

function notifyPelanggan(array $booking): array {
    $target    = $booking['wa_number'];
    $timeStr   = formatWIB($booking['start_time']);
    $durHours  = $booking['duration_hours'] ?? null;
    $durasiStr = (!$durHours || $durHours >= 5) ? 'Loss Table' : "{$durHours} Jam";

    $message = implode("\n", [
        '✅ *BOOKING DIKONFIRMASI — Berlin Pool & Bistro*',
        '━━━━━━━━━━━━━━━━━━━━',
        "Halo *{$booking['guest_name']}*, reservasi Anda telah dikonfirmasi! 🎉",
        '',
        "📋 Ref     : #{$booking['booking_ref']}",
        "🎯 Meja    : {$booking['table_label']}",
        "🕐 Waktu   : {$timeStr}",
        "⏳ Durasi  : {$durasiStr}",
        '━━━━━━━━━━━━━━━━━━━━',
        '📍 *Berlin Pool & Bistro*',
        'Tunjukkan kode referensi ini saat tiba. Sampai jumpa! 🎱',
    ]);

    return sendWA($target, $message);
}

function notifyTolak(array $booking, string $alasan = 'lainnya'): array {
    $target  = $booking['wa_number'];
    $timeStr = formatWIB($booking['start_time']);

    $alasanMap = [
        'spam'         => 'Booking terdeteksi sebagai spam / percobaan berulang.',
        'data_invalid' => 'Data booking tidak valid atau tidak dapat diverifikasi.',
        'meja_error'   => 'Terjadi kesalahan pada ketersediaan meja.',
        'lainnya'      => 'Booking tidak dapat diproses saat ini.',
    ];
    $alasanText = $alasanMap[$alasan] ?? $alasanMap['lainnya'];

    $message = implode("\n", [
        '❌ *BOOKING DITOLAK — Berlin Pool & Bistro*',
        '━━━━━━━━━━━━━━━━━━━━',
        "Halo *{$booking['guest_name']}*, mohon maaf reservasi Anda tidak dapat kami proses.",
        '',
        "📋 Ref    : #{$booking['booking_ref']}",
        "🎯 Meja   : {$booking['table_label']}",
        "🕐 Waktu  : {$timeStr}",
        '',
        "📌 Alasan : {$alasanText}",
        '━━━━━━━━━━━━━━━━━━━━',
        'Silakan hubungi kami langsung atau lakukan booking ulang.',
        '📍 *Berlin Pool & Bistro*',
        'IG : @billiard.berlin',
    ]);

    return sendWA($target, $message);
}
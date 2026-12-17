<?php
declare(strict_types=1);

// This file, the per-site credential and the retry queue live outside public_html.
function crmDeliver(array $settings, string $payload, string $expected): bool {
    $url = 'https://oymuqllnmocfzmghbmcp.supabase.co/rest/v1/rpc/receive_solvex_website';
    if (PHP_SAPI === 'cli-server' && isset($settings['test_url']) &&
        preg_match('~^http://127\.0\.0\.1:[0-9]+/test$~D', $settings['test_url'])) {
        $url = $settings['test_url'];
    }
    if (!preg_match('/^[a-f0-9]{64}$/D', $settings['key'] ?? '')) return false;
    $handle = curl_init($url);
    curl_setopt_array($handle, [
        CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => 2, CURLOPT_TIMEOUT => 4,
        CURLOPT_POSTFIELDS => $payload,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'apikey: sb_publishable_2coc30rQ7-dKGMCz78W2Jg_dHsAWrBI',
            'X-Solvex-Form: ' . $settings['key']],
    ]);
    $result = curl_exec($handle);
    $code = curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    return $code === 200 && is_string($result) && json_decode($result, true) === $expected;
}

function crmStage(array $settings, array $submission): string {
    $dir = $settings['queue'];
    if (!is_dir($dir) && !mkdir($dir, 0700, true) && !is_dir($dir)) throw new RuntimeException('queue');
    $payload = json_encode(['submission'=>$submission], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    $path = $dir . '/' . $submission['reference'] . '.tmp';
    $f = fopen($path, 'xb');
    if (!$f) throw new RuntimeException('queue');
    try {
        chmod($path, 0600);
        if (fwrite($f, $payload) !== strlen($payload) || !fflush($f)) throw new RuntimeException('queue');
    } finally { fclose($f); }
    return $path;
}

function crmDrain(array $settings, int $limit = 1): void {
    $dir = $settings['queue'];
    if (!is_dir($dir)) return;
    $lock = fopen($dir . '/.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) return;
    try {
        $now = time();
        $files = glob($dir . '/SVX-WEB-*.json') ?: [];
        foreach ($files as $file) {
            if ($limit <= 0 || filemtime($file) > $now) continue;
            --$limit;
            $ref = basename($file, '.json');
            if (crmDeliver($settings, file_get_contents($file), $ref)) {
                unlink($file);
            } else {
                touch($file, $now + 120);
                error_log('Solvex CRM pendiente ' . $ref);
            }
        }
    } finally { flock($lock, LOCK_UN); fclose($lock); }
}

function crmSettings(array $config): ?array {
    if (PHP_SAPI === 'cli-server' && getenv('SOLVEX_CONFIG_PATH')) return $config['test_crm'] ?? null;
    $file = __DIR__ . '/crm-key.php';
    if (!is_file($file)) return null;
    return ['key'=>require $file, 'queue'=>__DIR__ . '/var/website'];
}
if (PHP_SAPI === 'cli' && realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    $settings = crmSettings([]);
    if (!$settings) exit(2);
    if (($argv[1] ?? '') === '--probe') {
        $ok = crmDeliver($settings, '{"submission":{"probe":true}}', 'ready');
        echo $ok ? "CRM listo\n" : "CRM no disponible\n";
        exit($ok ? 0 : 1);
    }
    crmDrain($settings, 20);
    echo 'Pendientes ' . count(glob($settings['queue'].'/*.json') ?: []) . PHP_EOL;
}

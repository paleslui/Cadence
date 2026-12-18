<?php
/**
 * Cadence sync endpoint — a dumb, authenticated store for one encrypted blob.
 *
 * It cannot read your data: the payload is encrypted on the device before it
 * gets here (AES-GCM, key derived from a passphrase this server never sees).
 * Consequently it cannot merge either — merging happens on the device.
 *
 * All this does is hold the latest blob and a revision number, so two devices
 * can't overwrite each other unnoticed:
 *
 *   GET  -> { rev, payload }              current state (payload null if empty)
 *   POST -> { rev, payload }              store, but only if rev matches
 *                                         mismatch -> 409 + the current state,
 *                                         so the client re-merges and retries.
 *
 * Auth: Authorization: Bearer <token>
 */

// ---------------------------------------------------------------- config ----
$CONFIG = require __DIR__ . '/config.php';
$TOKEN     = $CONFIG['token'];
$DATA_FILE = $CONFIG['data_file'];
$ORIGINS   = $CONFIG['allowed_origins'];

// ------------------------------------------------------------------ cors ----
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (in_array('*', $ORIGINS, true) || in_array($origin, $ORIGINS, true)) {
    header('Access-Control-Allow-Origin: ' . ($origin !== '' ? $origin : '*'));
    header('Vary: Origin');
}
header('Access-Control-Allow-Headers: Authorization, Content-Type');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Max-Age: 86400');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }

// ------------------------------------------------------------------ auth ----
function bearer_token(): string {
    $h = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($h === '' && function_exists('apache_request_headers')) {
        foreach (apache_request_headers() as $k => $v) {
            if (strcasecmp($k, 'Authorization') === 0) { $h = $v; break; }
        }
    }
    return preg_match('/^Bearer\s+(.+)$/i', trim($h), $m) ? trim($m[1]) : '';
}

function fail(int $code, string $msg): void {
    http_response_code($code);
    echo json_encode(['error' => $msg]);
    exit;
}

if ($TOKEN === '' || $TOKEN === 'CHANGE_ME') fail(500, 'Server token is not configured.');
// hash_equals: constant time, so the token can't be guessed by timing responses.
if (!hash_equals($TOKEN, bearer_token())) fail(401, 'Bad or missing token.');

// --------------------------------------------------------------- storage ----
function read_state(string $file): array {
    if (!file_exists($file)) return ['rev' => 0, 'payload' => null, 'updatedAt' => null];
    $raw = file_get_contents($file);
    $data = json_decode($raw, true);
    return is_array($data) ? $data : ['rev' => 0, 'payload' => null, 'updatedAt' => null];
}

function write_state(string $file, array $state): void {
    $dir = dirname($file);
    if (!is_dir($dir) && !mkdir($dir, 0700, true) && !is_dir($dir)) {
        fail(500, 'Cannot create the data directory.');
    }
    // Write to a temp file and rename: a crash mid-write can't leave a truncated
    // blob behind, which would be unrecoverable since we can't read it to repair.
    $tmp = $file . '.tmp';
    if (file_put_contents($tmp, json_encode($state), LOCK_EX) === false) {
        fail(500, 'Cannot write data.');
    }
    if (!rename($tmp, $file)) fail(500, 'Cannot commit data.');
    @chmod($file, 0600);
}

// ----------------------------------------------------------------- routes ----
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $state = read_state($DATA_FILE);
    echo json_encode([
        'rev'       => (int) $state['rev'],
        'payload'   => $state['payload'],
        'updatedAt' => $state['updatedAt'] ?? null,
    ]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    // Reject an oversized body before buffering it into memory. The decoded
    // payload is capped again below; this just stops a huge upload early.
    if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 8 * 1024 * 1024) fail(413, 'Payload too large.');
    $body = json_decode(file_get_contents('php://input'), true);
    if (!is_array($body) || !array_key_exists('payload', $body)) fail(400, 'Expected { rev, payload }.');

    $sent    = isset($body['rev']) ? (int) $body['rev'] : -1;
    $payload = $body['payload'];

    if (!is_array($payload) || ($payload['v'] ?? null) !== 1
        || empty($payload['ct']) || empty($payload['iv']) || empty($payload['salt'])) {
        fail(400, 'Payload is not a v1 encrypted blob.');
    }
    if (strlen(json_encode($payload)) > 8 * 1024 * 1024) fail(413, 'Payload too large.');

    $state = read_state($DATA_FILE);
    $rev   = (int) $state['rev'];

    if ($sent !== $rev) {
        // Someone else wrote since this client last read. Hand back the current
        // state so it can merge and try again — never silently overwrite.
        http_response_code(409);
        echo json_encode([
            'error'     => 'Revision conflict.',
            'rev'       => $rev,
            'payload'   => $state['payload'],
            'updatedAt' => $state['updatedAt'] ?? null,
        ]);
        exit;
    }

    $next = ['rev' => $rev + 1, 'payload' => $payload, 'updatedAt' => gmdate('c')];
    write_state($DATA_FILE, $next);
    echo json_encode(['rev' => $next['rev'], 'updatedAt' => $next['updatedAt']]);
    exit;
}

fail(405, 'Method not allowed.');

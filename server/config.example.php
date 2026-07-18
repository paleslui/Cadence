<?php
/**
 * Copy to config.php next to sync.php and edit. config.php is gitignored.
 */
return [
    // A long random secret. Generate one with:  openssl rand -hex 32
    // Paste the same value into Cadence › Settings › Sync on each device.
    'token' => 'CHANGE_ME',

    // Where the encrypted blob lives. Keep it OUTSIDE the web root so it can
    // never be fetched directly, even if PHP is misconfigured. On Hostpoint the
    // site root is typically .../www/cadence.novus-opus.ch, so one level up is
    // not web-accessible:
    'data_file' => __DIR__ . '/../cadence-data/state.json',

    // Origins allowed to call this endpoint. The native Android app reports
    // http://localhost; the web app reports its own domain.
    'allowed_origins' => [
        'https://cadence.novus-opus.ch',
        'http://localhost',
        'https://localhost',
        'capacitor://localhost',
    ],
];

<?php
declare(strict_types=1);

use PHPMailer\PHPMailer\PHPMailer;
require_once __DIR__ . '/crm-web.php';

final class FormError extends RuntimeException {
    public function __construct(string $message, public int $status = 422) {parent::__construct($message);}
}
function respond(array $data, int $status = 200): never {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}
function field(string $key, int $max, bool $required = false): string {
    $value = $_POST[$key] ?? '';
    if (!is_string($value)) throw new FormError('Revisa los datos del formulario.');
    $value = trim($value);
    if (!mb_check_encoding($value, 'UTF-8') || mb_strlen($value) > $max || ($required && $value === '') || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', $value)) throw new FormError('Completa los campos requeridos con datos válidos.');
    return $value;
}
function rateLimit(string $directory, string $secret): void {
    if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) throw new RuntimeException('state');
    $handle = fopen($directory . '/limits.json', 'c+');
    if (!$handle) throw new RuntimeException('state');
    try {
        if (!flock($handle, LOCK_EX)) throw new RuntimeException('lock');
        $all = json_decode(stream_get_contents($handle), true) ?: [];
        $now = time();
        $all = array_filter($all, fn($item) => ($item['until'] ?? 0) > $now);
        // REMOTE_ADDR is supplied by the server; do not trust client forwarding headers.
        $key = hash_hmac('sha256', $_SERVER['REMOTE_ADDR'] ?? 'unknown', $secret);
        $buckets = [$key => [5, 3600], 'global' => [40, 3600], 'minute' => [8, 60], 'daily' => [80, 86400]];
        foreach ($buckets as $id => [$limit, $window]) {
            if (($all[$id]['count'] ?? 0) >= $limit) throw new FormError('Recibimos varias solicitudes recientemente. Intenta más tarde o escribe a contacto@solvexsolar.cl.', 429);
        }
        foreach ($buckets as $id => [$limit, $window]) {
            $all[$id] = ['count' => ($all[$id]['count'] ?? 0) + 1, 'until' => $all[$id]['until'] ?? $now + $window];
        }
        rewind($handle); ftruncate($handle, 0);
        if (fwrite($handle, json_encode($all)) === false) throw new RuntimeException('state');
        fflush($handle);
    } finally {flock($handle, LOCK_UN); fclose($handle);}
}
function attachments(): array {
    if (!isset($_FILES['bills'])) return [];
    $files = $_FILES['bills'];
    foreach (['name','tmp_name','size','error'] as $key) {
        if (!isset($files[$key]) || !is_array($files[$key])) throw new FormError('No pudimos leer los adjuntos. Vuelve a seleccionarlos.');
    }
    if (count($files['name']) > 3) throw new FormError('Adjunta como máximo 3 archivos.');
    $accepted = []; $total = 0; $finfo = new finfo(FILEINFO_MIME_TYPE);
    foreach ($files['name'] as $i => $name) {
        $error = $files['error'][$i] ?? UPLOAD_ERR_NO_FILE;
        if ($error === UPLOAD_ERR_NO_FILE) continue;
        if ($error !== UPLOAD_ERR_OK) throw new FormError('No pudimos recibir una boleta. Revisa que cada archivo pese como máximo 5 MB y vuelve a seleccionarlo.');
        $tmp = $files['tmp_name'][$i] ?? '';
        if (!is_string($name) || !is_string($tmp) || !is_uploaded_file($tmp)) throw new FormError('Archivo adjunto inválido.');
        $size = filesize($tmp); $total += $size;
        if (!$size || $size > 5 * 1024 * 1024 || $total > 10 * 1024 * 1024) throw new FormError('Máximo 5 MB por archivo y 10 MB en total.');
        $extension = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        $mime = $finfo->file($tmp);
        $types = ['pdf' => 'application/pdf', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png'];
        if (!isset($types[$extension]) || $types[$extension] !== $mime) throw new FormError('Adjunta únicamente archivos PDF, JPG o PNG válidos.');
        if ($extension === 'pdf') {
            $handle = fopen($tmp, 'rb'); $signature = fread($handle, 5); fclose($handle);
            if ($signature !== '%PDF-') throw new FormError('La boleta PDF no es válida.');
        } elseif (@getimagesize($tmp) === false) throw new FormError('La fotografía adjunta no es válida.');
        $accepted[] = ['path' => $tmp, 'name' => 'boleta-' . (count($accepted) + 1) . '.' . $extension, 'mime' => $mime];
    }
    return $accepted;
}

try {
    $method = $_SERVER['REQUEST_METHOD'] ?? '';
    if (!in_array($method, ['GET', 'POST'], true)) {header('Allow: GET, POST'); throw new FormError('Método no permitido.', 405);}
    $configPath = getenv('SOLVEX_CONFIG_PATH') ?: __DIR__ . '/config.php';
    $config = is_file($configPath) ? require $configPath : [];
    $transport = is_array($config) ? ($config['transport'] ?? 'smtp') : '';
    $sender = is_array($config) ? ($config['sender_email'] ?? $config['smtp_user'] ?? '') : '';
    $formSecret = is_array($config) ? ($config['form_secret'] ?? $config['smtp_password'] ?? '') : '';
    $configured = is_array($config) && filter_var($sender, FILTER_VALIDATE_EMAIL)
        && filter_var($config['recipient'] ?? '', FILTER_VALIDATE_EMAIL)
        && in_array($transport, ['smtp', 'mail'], true)
        && ($transport === 'smtp'
            ? !empty($config['smtp_password']) && !empty($config['smtp_user'])
            : function_exists('mail') && is_string($formSecret) && strlen($formSecret) >= 32);
    if (!$configured) {
        respond(['ready' => false, 'error' => 'El formulario no está disponible por ahora. Escríbenos a contacto@solvexsolar.cl.'], 503);
    }
    $crm = crmSettings($config);
    session_name('solvex_contact');
    session_set_cookie_params(['httponly' => true, 'samesite' => 'Lax', 'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off', 'path' => '/']);
    if (!session_start()) throw new RuntimeException('session');
    $now = time();
    $_SESSION['requests'] = array_filter($_SESSION['requests'] ?? [], fn($item) => ($item['expires'] ?? 0) > $now);
    if ($method === 'GET') {
        if (count($_SESSION['requests']) >= 8) array_shift($_SESSION['requests']);
        $token = bin2hex(random_bytes(24));
        $_SESSION['requests'][$token] = ['expires' => $now + 7200];
        if ($crm) {
            session_write_close();
            register_shutdown_function(static function () use ($crm) {
                if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
                try { crmDrain($crm); } catch (Throwable) { error_log('Solvex CRM retry unavailable'); }
            });
        }
        respond(['ready' => true, 'token' => $token]);
    }
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if (!in_array($origin, $config['allowed_origins'] ?? [], true)) throw new FormError('Abre el formulario desde la página de Solvex Solar.', 403);
    if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 11 * 1024 * 1024) throw new FormError('Los adjuntos superan el límite total de 10 MB.', 413);
    $token = field('token', 48, true);
    if (!preg_match('/^[a-f0-9]{48}$/', $token) || !isset($_SESSION['requests'][$token])) throw new FormError('El formulario expiró. Recarga la página antes de enviar.', 403);
    if (isset($_SESSION['requests'][$token]['sent'])) respond(['ok' => true, 'reference' => $_SESSION['requests'][$token]['sent']]);
    if (field('website', 300) !== '') throw new FormError('No pudimos validar la solicitud.', 422);
    rateLimit($config['state_dir'] ?? __DIR__ . '/var', $formSecret);
    $name = field('name', 120, true); $email = field('email', 180, true); $phone = field('phone', 30, true);
    if (mb_strlen($name) < 2 || preg_match('/[\r\n]/', $name . $email . $phone) || !filter_var($email, FILTER_VALIDATE_EMAIL) || !preg_match('/^[+\d\s()\-\.]{8,30}$/', $phone) || strlen(preg_replace('/\D/', '', $phone)) < 8 || strlen(preg_replace('/\D/', '', $phone)) > 15) throw new FormError('Revisa tu nombre, correo y teléfono.');
    $region = field('region', 100, true); $commune = field('commune', 100, true);
    $regions = ['Arica y Parinacota','Tarapacá','Antofagasta','Atacama','Coquimbo','Valparaíso','Metropolitana de Santiago','Libertador General Bernardo O’Higgins','Maule','Ñuble','Biobío','La Araucanía','Los Ríos','Los Lagos','Aysén del General Carlos Ibáñez del Campo','Magallanes y de la Antártica Chilena'];
    if (!in_array($region, $regions, true)) throw new FormError('Selecciona una región de la lista.');
    $property = field('property', 80, true); $connection = field('connection', 80, true);
    if (!in_array($property, ['Casa','Empresa o comercio','Parcela o campo','Otra propiedad'], true) || !in_array($connection, ['Sí','No','No lo sé / por confirmar'], true)) throw new FormError('Revisa el tipo de propiedad y su conexión eléctrica.');
    $bill = field('bill', 9); $message = field('message', 2000);
    if ($bill !== '' && (!ctype_digit($bill) || (int)$bill > 100000000)) throw new FormError('El pago mensual debe ser un monto válido en pesos chilenos.');
    if (field('consent', 1) !== '1') throw new FormError('Necesitamos tu autorización para gestionar la consulta.');
    $attachments = attachments();
    require_once __DIR__ . '/lib/Exception.php';
    require_once __DIR__ . '/lib/PHPMailer.php';
    require_once __DIR__ . '/lib/SMTP.php';
    $reference = 'SVX-WEB-' . (new DateTimeImmutable('now', new DateTimeZone('America/Santiago')))->format('Ymd') . '-' . strtoupper(bin2hex(random_bytes(3)));
    $fields = ['Nombre' => $name, 'Correo' => $email, 'Teléfono' => $phone, 'Región' => $region, 'Comuna' => $commune, 'Propiedad' => $property, 'Conexión eléctrica' => $connection, 'Pago mensual aproximado' => $bill === '' ? 'No informado' : '$' . number_format((int)$bill, 0, ',', '.') . ' CLP', 'Necesidad / mensaje' => $message ?: 'Sin comentarios', 'Boletas adjuntas' => (string) count($attachments), 'Autorización de contacto' => 'Aceptada en el formulario web'];
    // Optional campaign context. Treat all query-derived values as untrusted text.
    $campaignLabels = ['landing_page' => 'Página de entrada', 'service_interest' => 'Servicio de interés', 'utm_source' => 'Campaña: fuente', 'utm_medium' => 'Campaña: medio', 'utm_campaign' => 'Campaña: nombre', 'utm_content' => 'Campaña: contenido', 'utm_term' => 'Campaña: término', 'gclid' => 'Google click ID', 'gbraid' => 'Google braid ID', 'wbraid' => 'Google web braid ID', 'fbclid' => 'Meta click ID'];
    foreach ($campaignLabels as $key => $label) {
        $value = field($key, 200);
        if ($value !== '' && preg_match('~^[a-zA-Z0-9 _.,+/:\\x7E-]{1,200}$~D', $value)) $fields[$label] = $value;
    }
    $escape = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    $html = '<div style="font-family:Arial,sans-serif;color:#123e49;max-width:680px"><h1 style="font-size:24px">Nueva solicitud de cotización</h1><p><strong>' . $reference . '</strong></p><p>Solicitud desde el sitio de Solvex Solar. Responde a este correo para contactar al cliente.</p><table style="border-collapse:collapse;width:100%">';
    $text = "Nueva solicitud Solvex Solar\nReferencia: $reference\n\n";
    foreach ($fields as $key => $value) {$html .= '<tr><th style="text-align:left;vertical-align:top;padding:12px;border-bottom:1px solid #d3e2df">' . $escape($key) . '</th><td style="padding:12px;border-bottom:1px solid #d3e2df">' . nl2br($escape($value)) . '</td></tr>'; $text .= "$key: $value\n";}
    $html .= '</table><p style="font-size:13px">Solicitud de contacto, pendiente de evaluación técnica y comercial. Conserva los adjuntos para preparar la propuesta.</p></div>';
    $mail = new PHPMailer(true);
    if ($transport === 'mail') {
        $mail->isMail();
    } else {
        $mail->isSMTP(); $mail->Host = $config['smtp_host'] ?? 'smtp.hostinger.com';
        $mail->SMTPAuth = true; $mail->Username = $config['smtp_user']; $mail->Password = $config['smtp_password'];
        $mail->SMTPSecure = $config['smtp_security'] ?? PHPMailer::ENCRYPTION_SMTPS;
        $mail->Port = (int)($config['smtp_port'] ?? 465); $mail->Timeout = 20; $mail->Timelimit = 30; $mail->SMTPDebug = 0;
    }
    $mail->CharSet = PHPMailer::CHARSET_UTF8;
    $mail->setFrom($sender, $config['sender_name'] ?? 'Solvex Solar');
    $mail->addAddress($config['recipient']); $mail->addReplyTo($email, $name);
    $mail->Subject = "Solicitud de cotización · $reference";
    $mail->isHTML(true); $mail->Body = $html; $mail->AltBody = $text;
    foreach ($attachments as $attachment) $mail->addAttachment($attachment['path'], $attachment['name'], PHPMailer::ENCODING_BASE64, $attachment['mime']);
    $queued = null;
    if ($crm) {
        $attr = fn($key) => $fields[$campaignLabels[$key]] ?? '';
        $queued = crmStage($crm, [
            'reference'=>$reference, 'received'=>gmdate('c'), 'consent'=>true,
            'customer'=>compact('name','email','phone','region','commune') + ['bill'=>(int)$bill],
            'solar'=>['site'=>$property, 'connection'=>$connection, 'note'=>$message,
                'spend'=>$bill === '' ? '' : $fields['Pago mensual aproximado'],
                'attachments'=>count($attachments), 'service'=>$attr('service_interest'),
                'landing'=>$attr('landing_page'), 'campaign'=>$attr('utm_campaign'),
                'medium'=>$attr('utm_medium'), 'ad'=>$attr('utm_source'), 'content'=>$attr('utm_content')],
        ]);
    }
    try {
        $mail->send();
    } catch (Throwable $failure) {
        if ($queued) unlink($queued);
        throw $failure;
    }
    $_SESSION['requests'][$token]['sent'] = $reference;
    session_write_close();
    if ($queued) {
        try {
            if (!rename($queued, substr($queued, 0, -4) . '.json')) throw new RuntimeException('queue');
            crmDrain($crm, 2);
        } catch (Throwable) { error_log('Solvex CRM revisar ' . $reference); }
    }
    respond(['ok' => true, 'reference' => $reference]);
} catch (FormError $error) {respond(['error' => $error->getMessage()], $error->status);
} catch (Throwable $error) {
    // Never log the submitted body, attachment content, SMTP credentials or exception details.
    error_log('Solvex contact: delivery unavailable');
    respond(['error' => 'No pudimos enviar tu solicitud. Tus datos siguen en el formulario. Intenta nuevamente o escribe a contacto@solvexsolar.cl.'], 503);
}

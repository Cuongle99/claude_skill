<?php
/**
 * Shared bootstrap and JSON bridge helpers for leo-ui-kit PHP scripts.
 * Read-only by default; write scripts must still guard their own operations.
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}

const LEO_UI_KIT_JSON_START = '<<<LEO_UI_KIT_JSON>>>';
const LEO_UI_KIT_JSON_END = '<<<END_LEO_UI_KIT_JSON>>>';

function leo_ui_kit_args()
{
    static $args = null;
    if ($args !== null) {
        return $args;
    }
    $args = array();
    global $argv;
    foreach (array_slice($argv, 1) as $token) {
        if (strpos($token, '--') !== 0) {
            continue;
        }
        $body = substr($token, 2);
        $eq = strpos($body, '=');
        if ($eq === false) {
            $args[$body] = true;
        } else {
            $key = substr($body, 0, $eq);
            $value = substr($body, $eq + 1);
            if (isset($args[$key])) {
                $args[$key] = is_array($args[$key]) ? $args[$key] : array($args[$key]);
                $args[$key][] = $value;
            } else {
                $args[$key] = $value;
            }
        }
    }
    return $args;
}

function leo_ui_kit_arg($key, $default = null)
{
    $args = leo_ui_kit_args();
    return array_key_exists($key, $args) ? $args[$key] : $default;
}

function leo_ui_kit_bool_arg($key, $default = false)
{
    $value = leo_ui_kit_arg($key, null);
    if ($value === null) {
        return $default;
    }
    if ($value === true) {
        return true;
    }
    return in_array(strtolower((string) $value), array('1', 'true', 'yes', 'on'), true);
}

function leo_ui_kit_emit($data)
{
    $json = json_encode(array('ok' => true, 'data' => $data), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    echo "\n" . LEO_UI_KIT_JSON_START . "\n" . $json . "\n" . LEO_UI_KIT_JSON_END . "\n";
    exit(0);
}

function leo_ui_kit_error($message, $details = null, $code = 1)
{
    $payload = array('ok' => false, 'error' => (string) $message);
    if ($details !== null) {
        $payload['details'] = $details;
    }
    $json = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    echo "\n" . LEO_UI_KIT_JSON_START . "\n" . $json . "\n" . LEO_UI_KIT_JSON_END . "\n";
    exit($code);
}

function leo_ui_kit_root()
{
    $root = leo_ui_kit_arg('root');
    if (!$root) {
        leo_ui_kit_error('Missing --root=<path to PrestaShop root>.');
    }
    $root = rtrim(str_replace('\\', '/', (string) $root), '/');
    if (!is_file($root . '/config/config.inc.php')) {
        leo_ui_kit_error("PrestaShop bootstrap not found under {$root}");
    }
    return $root;
}

function leo_ui_kit_bootstrap()
{
    static $booted = false;
    $root = leo_ui_kit_root();
    if ($booted) {
        return $root;
    }
    ob_start();
    require_once $root . '/config/config.inc.php';
    $noise = ob_get_clean();
    unset($noise);

    $context = Context::getContext();
    $defaultShop = (int) Configuration::get('PS_SHOP_DEFAULT');
    $idShop = (int) leo_ui_kit_arg('shop', $defaultShop ?: 1);
    if ($idShop <= 0) {
        $idShop = $defaultShop ?: 1;
    }
    if ((int) $context->shop->id !== $idShop) {
        $shop = new Shop($idShop);
        if (!Validate::isLoadedObject($shop)) {
            leo_ui_kit_error("Shop {$idShop} not found.");
        }
        $context->shop = $shop;
        Shop::setContext(Shop::CONTEXT_SHOP, $idShop);
    }
    $defaultLang = (int) Configuration::get('PS_LANG_DEFAULT');
    $idLang = (int) leo_ui_kit_arg('lang', $defaultLang);
    if ($idLang <= 0) {
        $idLang = $defaultLang;
    }
    $language = new Language($idLang);
    if (!Validate::isLoadedObject($language)) {
        leo_ui_kit_error("Language {$idLang} not found.");
    }
    $context->language = $language;
    $booted = true;
    return $root;
}

function leo_ui_kit_default_lang()
{
    return (int) Configuration::get('PS_LANG_DEFAULT');
}

function leo_ui_kit_default_shop()
{
    return (int) Configuration::get('PS_SHOP_DEFAULT');
}

function leo_ui_kit_db()
{
    return Db::getInstance();
}

function leo_ui_kit_table($name)
{
    return _DB_PREFIX_ . $name;
}

function leo_ui_kit_run($callback)
{
    try {
        leo_ui_kit_bootstrap();
        $result = call_user_func($callback);
        leo_ui_kit_emit($result);
    } catch (Throwable $e) {
        leo_ui_kit_error(get_class($e) . ': ' . $e->getMessage(), array(
            'file' => $e->getFile(),
            'line' => $e->getLine(),
            'trace' => explode("\n", $e->getTraceAsString()),
        ));
    }
}

function leo_ui_kit_read_json_arg($key)
{
    $value = leo_ui_kit_arg($key);
    if ($value === null || $value === true || $value === '') {
        leo_ui_kit_error("Missing --{$key}=<value>.");
    }
    if (is_string($value) && is_file($value)) {
        $value = file_get_contents($value);
    }
    $decoded = json_decode($value, true);
    if (json_last_error() !== JSON_ERROR_NONE) {
        leo_ui_kit_error("Invalid JSON for --{$key}: " . json_last_error_msg());
    }
    return $decoded;
}

function leo_ui_kit_sha($value)
{
    return hash('sha256', (string) $value);
}

function leo_ui_kit_shop_url($idShop)
{
    $db = Db::getInstance();
    $row = $db->getRow(
        'SELECT * FROM `' . _DB_PREFIX_ . 'shop_url` WHERE id_shop = ' . (int) $idShop . ' ORDER BY main DESC, active DESC, id_shop_url ASC'
    );
    if (!$row) {
        return null;
    }
    $ssl = (int) Configuration::get('PS_SSL_ENABLED');
    $domain = $ssl && !empty($row['domain_ssl']) ? $row['domain_ssl'] : $row['domain'];
    $scheme = $ssl ? 'https' : 'http';
    return $scheme . '://' . $domain . $row['physical_uri'] . $row['virtual_uri'];
}

function leo_ui_kit_theme_info($idShop)
{
    $db = Db::getInstance();
    $themeName = $db->getValue('SELECT theme_name FROM `' . _DB_PREFIX_ . 'shop` WHERE id_shop = ' . (int) $idShop);
    $dir = _PS_ROOT_DIR_ . '/themes/' . $themeName;
    $info = array(
        'name' => $themeName,
        'dir' => $dir,
        'display_name' => null,
        'version' => null,
    );
    $yml = $dir . '/config/theme.yml';
    if (is_file($yml)) {
        $text = file_get_contents($yml);
        if (preg_match('/^display_name:\s*(.+)$/m', $text, $m)) {
            $info['display_name'] = trim($m[1], " \t\"'");
        }
        if (preg_match('/^version:\s*(.+)$/m', $text, $m)) {
            $info['version'] = trim($m[1], " \t\"'");
        }
    }
    return $info;
}

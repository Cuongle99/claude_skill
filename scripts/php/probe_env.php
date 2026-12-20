<?php
require_once __DIR__ . '/bootstrap.php';

leo_ui_kit_run(function () {
    $db = Db::getInstance();
    $idShop = (int) Context::getContext()->shop->id;
    $defaultLang = leo_ui_kit_default_lang();
    $langs = $db->executeS(
        'SELECT id_lang, name, iso_code, language_code, active FROM `' . _DB_PREFIX_ . 'lang` ORDER BY id_lang ASC'
    );
    return array(
        'psVersion' => _PS_VERSION_,
        'phpVersion' => PHP_VERSION,
        'root' => _PS_ROOT_DIR_,
        'shop' => array(
            'id' => $idShop,
            'name' => Context::getContext()->shop->name,
            'url' => leo_ui_kit_shop_url($idShop),
        ),
        'theme' => leo_ui_kit_theme_info($idShop),
        'language' => array(
            'defaultId' => $defaultLang,
            'languages' => $langs,
        ),
        'config' => array(
            'PS_LANG_DEFAULT' => Configuration::get('PS_LANG_DEFAULT'),
            'PS_SHOP_DEFAULT' => Configuration::get('PS_SHOP_DEFAULT'),
            'PS_HOME_CATEGORY' => Configuration::get('PS_HOME_CATEGORY'),
            'PS_SSL_ENABLED' => Configuration::get('PS_SSL_ENABLED'),
        ),
        'modules' => array(
            'leoelements' => Module::isInstalled('leoelements'),
            'leoelementsEnabled' => Module::isEnabled('leoelements'),
        ),
    );
});

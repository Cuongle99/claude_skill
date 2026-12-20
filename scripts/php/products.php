<?php
require_once __DIR__ . '/bootstrap.php';

/**
 * Product List template helper: verify a template and create a new one through Leo's
 * own model + template generator (mirrors AdminLeoElementsProductListController::saveTplFile).
 * Dry-run is the default; pass --apply to write the .tpl file and the product_list record.
 */

function leo_products_theme_dir()
{
    $theme = leo_ui_kit_theme_info((int) Context::getContext()->shop->id);
    return $theme['dir'];
}

function leo_products_fragment_path($name, $themeDir, $moduleDir)
{
    foreach (array($themeDir, $moduleDir) as $dir) {
        $file = rtrim($dir, '/\\') . '/' . $name . '.tpl';
        if (is_file($file)) {
            return $file;
        }
    }
    return null;
}

function leo_products_convert($elements, $themeDir, $moduleDir, &$missing)
{
    $tpl = '';
    foreach ($elements as $element) {
        if (!is_array($element) || empty($element['name'])) {
            continue;
        }
        $name = $element['name'];
        if ($name === 'functional_buttons') {
            $tpl .= LeoECSetting::getProductFunctionalButtons();
            if (!empty($element['element']) && is_array($element['element'])) {
                $tpl .= leo_products_convert($element['element'], $themeDir, $moduleDir, $missing);
            }
            $tpl .= '</div>';
        } elseif ($name === 'code') {
            $tpl .= isset($element['code']) ? $element['code'] : '';
        } else {
            $file = leo_products_fragment_path($name, $themeDir, $moduleDir);
            if (!$file) {
                $missing[] = $name;
                continue;
            }
            $tpl .= file_get_contents($file);
        }
    }
    return $tpl;
}

function leo_products_generate_tpl($params, &$missing)
{
    $themeDir = leo_products_theme_dir() . '/modules/leoelements/views/templates/front/products/';
    $moduleDir = _PS_MODULE_DIR_ . 'leoelements/views/templates/front/products/';
    $gridLeft = isset($params['gridLeft']) && is_array($params['gridLeft']) ? $params['gridLeft'] : array();
    $gridRight = isset($params['gridRight']) && is_array($params['gridRight']) ? $params['gridRight'] : array();
    $tpl = LeoECSetting::getProductContainer();
    $tpl .= LeoECSetting::getProductLeftBlock() . leo_products_convert($gridLeft, $themeDir, $moduleDir, $missing) . "</div>\n";
    $tpl .= LeoECSetting::getProductRightBlock() . leo_products_convert($gridRight, $themeDir, $moduleDir, $missing) . "</div>\n";
    $tpl .= LeoECSetting::getProductContainerEnd();
    $tpl = preg_replace('/\{\*[\s\S]*?\*\}/', '', $tpl);
    $tpl = str_replace(" mod='leoelements'", '', $tpl);
    $licence = method_exists('leoECHelper', 'getLicenceTPL') ? leoECHelper::getLicenceTPL() : '';
    return $licence . $tpl;
}

leo_ui_kit_run(function () {
    $action = leo_ui_kit_arg('action', 'verify');
    require_once _PS_MODULE_DIR_ . 'leoelements/leoECHelper.php';
    require_once _PS_MODULE_DIR_ . 'leoelements/classes/LeoElementsProductListModel.php';
    $db = Db::getInstance();
    $p = _DB_PREFIX_;
    $idShop = (int) Context::getContext()->shop->id;

    if ($action === 'verify') {
        $key = (string) leo_ui_kit_arg('key', '');
        if ($key === '') {
            leo_ui_kit_error('products verify requires --key=<plist_key>.');
        }
        $row = $db->getRow(
            'SELECT pl.*, ps.active AS shop_active, ps.active_mobile, ps.active_tablet
             FROM `' . $p . 'leoelements_product_list` pl
             LEFT JOIN `' . $p . 'leoelements_product_list_shop` ps ON ps.id_leoelements_product_list = pl.id_leoelements_product_list AND ps.id_shop = ' . $idShop . '
             WHERE pl.plist_key = "' . pSQL($key) . '"'
        );
        if (!$row) {
            leo_ui_kit_error("Product List template \"{$key}\" does not exist.");
        }
        $themeDir = leo_products_theme_dir();
        $file = $themeDir . '/modules/leoelements/views/templates/front/products/' . $key . '.tpl';
        $moduleFile = _PS_MODULE_DIR_ . 'leoelements/views/templates/front/products/' . $key . '.tpl';
        return array(
            'key' => $key,
            'name' => $row['name'],
            'id' => (int) $row['id_leoelements_product_list'],
            'shopActive' => (int) $row['shop_active'] === 1,
            'themeTemplate' => array('path' => $file, 'exists' => is_file($file), 'bytes' => is_file($file) ? filesize($file) : null),
            'moduleTemplate' => array('path' => $moduleFile, 'exists' => is_file($moduleFile)),
            'valid' => (int) $row['shop_active'] === 1 && is_file($file),
        );
    }

    if ($action === 'create') {
        $planPath = leo_ui_kit_arg('plan');
        if (!$planPath || !is_file($planPath)) {
            leo_ui_kit_error('products create requires --plan=<template-plan.json>.');
        }
        $plan = json_decode(file_get_contents($planPath), true);
        if (!is_array($plan)) {
            leo_ui_kit_error('Template plan is not valid JSON.');
        }
        $key = isset($plan['plist_key']) ? trim((string) $plan['plist_key']) : '';
        $name = isset($plan['name']) ? trim((string) $plan['name']) : '';
        $class = isset($plan['class']) ? trim((string) $plan['class']) : '';
        $params = isset($plan['params']) && is_array($plan['params']) ? $plan['params'] : null;
        if (!preg_match('/^plist[A-Za-z0-9]{3,60}$/', $key)) {
            leo_ui_kit_error('plist_key must start with "plist" and use letters/numbers (4-64 chars).');
        }
        if ($name === '') {
            leo_ui_kit_error('Template name is required.');
        }
        if (!$params || empty($params['gridLeft']) && empty($params['gridRight'])) {
            leo_ui_kit_error('params.gridLeft or params.gridRight is required.');
        }
        if ($db->getValue('SELECT id_leoelements_product_list FROM `' . $p . 'leoelements_product_list` WHERE plist_key = "' . pSQL($key) . '"')) {
            leo_ui_kit_error("Product List template \"{$key}\" already exists.");
        }
        $themeDir = leo_products_theme_dir() . '/modules/leoelements/views/templates/front/products/';
        $targetFile = $themeDir . $key . '.tpl';
        if (is_file($targetFile)) {
            leo_ui_kit_error("Template file already exists: {$targetFile}");
        }
        $missing = array();
        $tpl = leo_products_generate_tpl($params, $missing);
        if ($missing) {
            leo_ui_kit_error('Missing product-card fragment(s): ' . implode(', ', array_unique($missing)), array('missing' => array_values(array_unique($missing))));
        }
        $apply = leo_ui_kit_bool_arg('apply', false);
        $result = array(
            'dryRun' => !$apply,
            'key' => $key,
            'name' => $name,
            'class' => $class,
            'targetFile' => $targetFile,
            'tplBytes' => strlen($tpl),
            'tplHash' => leo_ui_kit_sha($tpl),
            'params' => $params,
        );
        if (!$apply) {
            $result['message'] = 'Dry run only. Re-run with --apply (after the user chose/created this template) to write the .tpl and product_list record.';
            return $result;
        }
        if (!is_dir($themeDir) && !mkdir($themeDir, 0775, true) && !is_dir($themeDir)) {
            leo_ui_kit_error("Cannot create template directory {$themeDir}");
        }
        $wrote = file_put_contents($targetFile, $tpl);
        if ($wrote === false) {
            leo_ui_kit_error("Could not write {$targetFile}");
        }
        $model = new LeoElementsProductListModel();
        $model->plist_key = $key;
        $model->name = $name;
        $model->class = $class;
        $model->type = 0;
        $model->active = 1;
        $model->active_mobile = 1;
        $model->active_tablet = 1;
        $model->params = json_encode($params, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if (!$model->add()) {
            @unlink($targetFile);
            leo_ui_kit_error('Could not create the product_list record; generated file removed.');
        }
        $id = (int) $model->id;
        // The model's custom add() inserts the shop row without the active column; activate it for this shop.
        $db->update('leoelements_product_list_shop', array('active' => 1, 'active_mobile' => 1, 'active_tablet' => 1), 'id_leoelements_product_list = ' . $id . ' AND id_shop = ' . $idShop);
        $row = $db->getRow('SELECT pl.*, ps.active AS shop_active FROM `' . $p . 'leoelements_product_list` pl LEFT JOIN `' . $p . 'leoelements_product_list_shop` ps ON ps.id_leoelements_product_list = pl.id_leoelements_product_list AND ps.id_shop = ' . $idShop . ' WHERE pl.id_leoelements_product_list = ' . $id);
        $result['recordId'] = $id;
        $result['fileExists'] = is_file($targetFile);
        $result['shopActive'] = (int) $row['shop_active'] === 1;
        $result['valid'] = $result['fileExists'] && $result['shopActive'];
        $result['message'] = 'Template record and .tpl were created. Verify the product card render on the frontend before assigning source_pl.';
        return $result;
    }

    leo_ui_kit_error("Unknown products action \"{$action}\". Use verify or create.");
});

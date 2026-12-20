<?php
require_once __DIR__ . '/bootstrap.php';

/**
 * Read-only runtime inventory for Leo Elements on the current shop.
 * Never writes to the database.
 */

function leo_runtime_parse_tree($content)
{
    if ($content === null || $content === '') {
        return array('valid' => false, 'empty' => true, 'error' => 'Content is empty', 'tree' => array());
    }
    $tree = json_decode($content, true);
    if (json_last_error() !== JSON_ERROR_NONE) {
        return array('valid' => false, 'empty' => false, 'error' => json_last_error_msg(), 'tree' => array());
    }
    if (!is_array($tree)) {
        return array('valid' => false, 'empty' => false, 'error' => 'Top-level JSON is not an array', 'tree' => array());
    }
    return array('valid' => true, 'empty' => false, 'error' => null, 'tree' => $tree);
}

function leo_runtime_walk_settings_refs($node, &$refs, $context)
{
    if (!is_array($node)) {
        return;
    }
    $settings = isset($node['settings']) && is_array($node['settings']) ? $node['settings'] : array();
    $type = isset($node['widgetType']) ? $node['widgetType'] : (isset($node['elType']) ? $node['elType'] : '');
    if (in_array($type, array('LeoProductCarousel', 'LeoProductTab'), true)) {
        if ($type === 'LeoProductCarousel') {
            $refs[] = array(
                'widgetType' => $type,
                'contentId' => $context['contentId'],
                'hook' => $context['hook'],
                'sectionId' => $context['sectionId'],
                'scope' => 'widget',
                'source' => isset($settings['source']) ? $settings['source'] : null,
                'category' => isset($settings['category']) ? $settings['category'] : null,
                'source_pl' => isset($settings['source_pl']) ? $settings['source_pl'] : null,
            );
        } else {
            $items = isset($settings['items']) && is_array($settings['items']) ? $settings['items'] : array();
            foreach ($items as $index => $item) {
                $refs[] = array(
                    'widgetType' => $type,
                    'contentId' => $context['contentId'],
                    'hook' => $context['hook'],
                    'sectionId' => $context['sectionId'],
                    'scope' => 'items[' . $index . ']',
                    'itemTitle' => isset($item['item_title']) ? $item['item_title'] : null,
                    'source' => isset($item['source']) ? $item['source'] : null,
                    'category' => isset($item['category']) ? $item['category'] : null,
                    'source_pl' => isset($item['source_pl']) ? $item['source_pl'] : null,
                );
            }
        }
    }
    foreach (array('module', 'source__desktop', 'source__tablet', 'source__mobile') as $key) {
        if (isset($settings[$key]) && $settings[$key] !== '' && $settings[$key] !== 'n') {
            $refs[] = array(
                'widgetType' => $type,
                'contentId' => $context['contentId'],
                'hook' => $context['hook'],
                'sectionId' => $context['sectionId'],
                'scope' => 'widget',
                'key' => $key,
                'value' => $settings[$key],
            );
        }
    }
    if (isset($node['elements']) && is_array($node['elements'])) {
        foreach ($node['elements'] as $child) {
            leo_runtime_walk_settings_refs($child, $refs, $context);
        }
    }
}

function leo_runtime_summarize_section($section, $index)
{
    $settings = isset($section['settings']) && is_array($section['settings']) ? $section['settings'] : array();
    $widgets = array();
    $columns = 0;
    $columnSizes = array();
    $elements = isset($section['elements']) && is_array($section['elements']) ? $section['elements'] : array();
    foreach ($elements as $child) {
        if (isset($child['elType']) && $child['elType'] === 'column') {
            $columns++;
            $cs = isset($child['settings']) && is_array($child['settings']) ? $child['settings'] : array();
            $columnSizes[] = isset($cs['_column_size']) ? $cs['_column_size'] : null;
        }
    }
    $collect = function ($node) use (&$collect, &$widgets) {
        if (!is_array($node)) {
            return;
        }
        if (isset($node['elType']) && $node['elType'] === 'widget' && !empty($node['widgetType'])) {
            $name = $node['widgetType'];
            $widgets[$name] = isset($widgets[$name]) ? $widgets[$name] + 1 : 1;
        }
        if (isset($node['elements']) && is_array($node['elements'])) {
            foreach ($node['elements'] as $child) {
                $collect($child);
            }
        }
    };
    $collect($section);
    $classes = isset($settings['css_classes']) ? $settings['css_classes'] : null;
    return array(
        'index' => $index,
        'id' => isset($section['id']) ? $section['id'] : null,
        'elType' => isset($section['elType']) ? $section['elType'] : null,
        'isInner' => isset($section['isInner']) ? $section['isInner'] : null,
        'title' => isset($settings['_title']) ? $settings['_title'] : null,
        'cssClasses' => $classes,
        'elementId' => isset($settings['_element_id']) ? $settings['_element_id'] : null,
        'layout' => isset($settings['layout']) ? $settings['layout'] : null,
        'columnCount' => $columns,
        'columnSizes' => $columnSizes,
        'widgetCount' => array_sum($widgets),
        'widgets' => $widgets,
        'hash' => hash('sha256', json_encode($section, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)),
    );
}

function leo_runtime_table_exists($table)
{
    $db = Db::getInstance();
    $rows = $db->executeS("SHOW TABLES LIKE '" . pSQL($table) . "'");
    return !empty($rows);
}

function leo_runtime_fetch_simple($sql, $fallback = array())
{
    try {
        $rows = Db::getInstance()->executeS($sql);
        return is_array($rows) ? $rows : $fallback;
    } catch (Throwable $e) {
        return $fallback;
    }
}

leo_ui_kit_run(function () {
    $db = Db::getInstance();
    $p = _DB_PREFIX_;
    $idShop = (int) Context::getContext()->shop->id;
    $idLang = (int) Context::getContext()->language->id;
    $defaultLang = leo_ui_kit_default_lang();
    $requestedProfile = (int) leo_ui_kit_arg('profile', 0);

    $shop = array(
        'id' => $idShop,
        'name' => Context::getContext()->shop->name,
        'url' => leo_ui_kit_shop_url($idShop),
    );
    $theme = leo_ui_kit_theme_info($idShop);
    $langs = leo_runtime_fetch_simple('SELECT id_lang, name, iso_code, language_code, active FROM `' . $p . 'lang` ORDER BY id_lang ASC');
    $language = array(
        'defaultId' => $defaultLang,
        'selectedId' => $idLang,
        'isDefault' => $defaultLang === $idLang,
        'languages' => $langs,
    );

    // Positions: position_key => hook => content_key.
    $positions = array();
    foreach (leo_runtime_fetch_simple('SELECT * FROM `' . $p . 'leoelements_positions`') as $row) {
        $params = json_decode(isset($row['params']) ? $row['params'] : '', true);
        $positions[$row['position_key']] = array(
            'id' => (int) $row['id_leoelements_positions'],
            'name' => $row['name'],
            'position' => $row['position'],
            'params' => is_array($params) ? $params : array(),
        );
    }

    // Contents for this shop.
    $contentRows = leo_runtime_fetch_simple(
        'SELECT c.id_leoelements_contents AS id, c.name, c.type, c.content_key, c.hook, c.active AS content_active,
                cs.active AS shop_active, cl.id_lang, cl.content, cl.content_autosave
         FROM `' . $p . 'leoelements_contents` c
         LEFT JOIN `' . $p . 'leoelements_contents_shop` cs ON cs.id_leoelements_contents = c.id_leoelements_contents AND cs.id_shop = ' . $idShop . '
         LEFT JOIN `' . $p . 'leoelements_contents_lang` cl ON cl.id_leoelements_contents = c.id_leoelements_contents AND cl.id_lang = ' . $idLang . '
         ORDER BY c.id_leoelements_contents ASC'
    );
    $contentsById = array();
    $contentsByKey = array();
    $contentRefs = array();
    foreach ($contentRows as $row) {
        $id = (int) $row['id'];
        $parsed = leo_runtime_parse_tree($row['content']);
        $sections = array();
        $tree = $parsed['tree'];
        if ($parsed['valid']) {
            foreach ($tree as $index => $section) {
                $sections[] = leo_runtime_summarize_section($section, $index);
                leo_runtime_walk_settings_refs($section, $contentRefs, array(
                    'contentId' => $id,
                    'hook' => $row['hook'],
                    'sectionId' => isset($section['id']) ? $section['id'] : null,
                ));
            }
        }
        $langRows = leo_runtime_fetch_simple(
            'SELECT id_lang, CHAR_LENGTH(content) AS content_len, SHA2(content, 256) AS content_hash,
                    CHAR_LENGTH(content_autosave) AS autosave_len, SHA2(content_autosave, 256) AS autosave_hash
             FROM `' . $p . 'leoelements_contents_lang`
             WHERE id_leoelements_contents = ' . $id . ' ORDER BY id_lang ASC'
        );
        $rowOut = array(
            'id' => $id,
            'name' => $row['name'],
            'type' => $row['type'],
            'contentKey' => $row['content_key'],
            'hook' => $row['hook'],
            'active' => (int) $row['content_active'] === 1,
            'shopActive' => $row['shop_active'] === null ? null : ((int) $row['shop_active'] === 1),
            'hasTargetLanguageContent' => $row['content'] !== null,
            'contentLength' => $row['content'] === null ? 0 : strlen($row['content']),
            'contentHash' => $row['content'] === null ? null : leo_ui_kit_sha($row['content']),
            'autosaveHash' => $row['content_autosave'] === null ? null : leo_ui_kit_sha($row['content_autosave']),
            'jsonValid' => $parsed['valid'],
            'jsonError' => $parsed['error'],
            'sectionCount' => count($sections),
            'sections' => $sections,
            'languageRows' => $langRows,
        );
        $contentsById[$id] = $rowOut;
        if (!empty($row['content_key'])) {
            $contentsByKey[$row['content_key']] = $rowOut;
        }
    }

    // Profiles and hook mappings.
    $profileRows = leo_runtime_fetch_simple(
        'SELECT p.id_leoelements_profiles AS id, p.name, p.group_box, p.profile_key, p.page, p.params,
                p.header, p.content, p.footer, p.product,
                ps.active, ps.active_mobile, ps.active_tablet,
                pl.friendly_url, pl.meta_title, pl.meta_description
         FROM `' . $p . 'leoelements_profiles` p
         INNER JOIN `' . $p . 'leoelements_profiles_shop` ps ON ps.id_leoelements_profiles = p.id_leoelements_profiles AND ps.id_shop = ' . $idShop . '
         LEFT JOIN `' . $p . 'leoelements_profiles_lang` pl ON pl.id_leoelements_profiles = p.id_leoelements_profiles AND pl.id_lang = ' . $idLang . '
         ORDER BY p.id_leoelements_profiles ASC'
    );
    $profiles = array();
    foreach ($profileRows as $row) {
        $params = json_decode(isset($row['params']) ? $row['params'] : '', true);
        if (!is_array($params)) {
            $params = array();
        }
        $hooks = array();
        $warnings = array();
        foreach (array('header', 'content', 'footer', 'product') as $field) {
            $positionKey = isset($row[$field]) ? $row[$field] : '';
            if ($positionKey && isset($positions[$positionKey])) {
                foreach ($positions[$positionKey]['params'] as $hook => $contentKey) {
                    if ($contentKey === '0' || $contentKey === '' || $contentKey === null) {
                        continue;
                    }
                    $hooks[$hook] = array('contentKey' => $contentKey, 'position' => $field, 'source' => 'position:' . $positionKey);
                }
            }
        }
        foreach ($params as $key => $value) {
            if (preg_match('/^(display[A-Za-z0-9]+)_(position[A-Za-z0-9]+)$/', $key, $m) && $value && $value !== '0') {
                if (!isset($hooks[$m[1]])) {
                    $hooks[$m[1]] = array('contentKey' => $value, 'position' => 'params', 'source' => 'profile_params');
                } elseif ($hooks[$m[1]]['contentKey'] !== $value) {
                    $warnings[] = 'Hook ' . $m[1] . ' differs between position and profile params.';
                }
            }
        }
        foreach ($hooks as $hook => &$mapping) {
            $content = isset($contentsByKey[$mapping['contentKey']]) ? $contentsByKey[$mapping['contentKey']] : null;
            $mapping['contentId'] = $content ? $content['id'] : null;
            $mapping['existsInShop'] = (bool) $content;
        }
        unset($mapping);
        $profiles[] = array(
            'id' => (int) $row['id'],
            'name' => $row['name'],
            'profileKey' => $row['profile_key'],
            'page' => $row['page'],
            'active' => (int) $row['active'] === 1,
            'activeMobile' => (int) $row['active_mobile'] === 1,
            'activeTablet' => (int) $row['active_tablet'] === 1,
            'friendlyUrl' => $row['friendly_url'],
            'positionKeys' => array('header' => $row['header'], 'content' => $row['content'], 'footer' => $row['footer'], 'product' => $row['product']),
            'hooks' => $hooks,
            'warnings' => $warnings,
        );
    }
    $activeProfileIds = array(
        'desktop' => null,
        'tablet' => null,
        'mobile' => null,
    );
    foreach ($profiles as $profile) {
        if ($profile['active']) {
            $activeProfileIds['desktop'] = $profile['id'];
        }
        if ($profile['activeTablet']) {
            $activeProfileIds['tablet'] = $profile['id'];
        }
        if ($profile['activeMobile']) {
            $activeProfileIds['mobile'] = $profile['id'];
        }
    }
    if ($activeProfileIds['tablet'] === null) {
        $activeProfileIds['tablet'] = $activeProfileIds['desktop'];
    }
    if ($activeProfileIds['mobile'] === null) {
        $activeProfileIds['mobile'] = $activeProfileIds['desktop'];
    }
    $selectedProfile = null;
    if ($requestedProfile > 0) {
        foreach ($profiles as $profile) {
            if ($profile['id'] === $requestedProfile) {
                $selectedProfile = $requestedProfile;
                break;
            }
        }
        if ($selectedProfile === null) {
            leo_ui_kit_error("Requested profile {$requestedProfile} was not found for shop {$idShop}.");
        }
    } else {
        $selectedProfile = $activeProfileIds['desktop'];
    }

    // Modules relevant to Leo UI conversion.
    $modules = leo_runtime_fetch_simple(
        'SELECT name, active, version FROM `' . $p . 'module`
         WHERE name LIKE "leo%" OR name IN ("blockgrouptop", "ps_emailsubscription", "ps_linklist", "ps_customersignin", "ps_shoppingcart", "ps_searchbar")
         ORDER BY name ASC'
    );
    $moduleMap = array();
    foreach ($modules as $module) {
        $moduleMap[$module['name']] = array(
            'active' => (int) $module['active'] === 1,
            'version' => $module['version'],
        );
    }

    // Widget registry (may fail if Leo plugin cannot initialize in CLI; report honestly).
    $widgets = array();
    $widgetsError = null;
    try {
        $moduleInstance = Module::getInstanceByName('leoelements');
        if (!$moduleInstance) {
            throw new RuntimeException('leoelements module instance not available');
        }
        $plugin = LeoElements\Plugin::instance();
        $types = $plugin->widgets_manager->get_widget_types();
        $configs = $plugin->widgets_manager->get_widget_types_config();
        foreach ($types as $name => $widget) {
            $config = isset($configs[$name]) && is_array($configs[$name]) ? $configs[$name] : array();
            $widgets[] = array(
                'name' => $name,
                'title' => isset($config['title']) ? $config['title'] : null,
                'editable' => array_key_exists('editable', $config) ? (bool) $config['editable'] : true,
                'showInPanel' => isset($config['show_in_panel']) ? (bool) $config['show_in_panel'] : null,
            );
        }
        usort($widgets, function ($a, $b) {
            return strcasecmp($a['name'], $b['name']);
        });
    } catch (Throwable $e) {
        $widgetsError = get_class($e) . ': ' . $e->getMessage();
    }

    // Product List templates and usage.
    $templates = array();
    if (leo_runtime_table_exists($p . 'leoelements_product_list')) {
        $templateRows = leo_runtime_fetch_simple(
            'SELECT pl.id_leoelements_product_list AS id, pl.plist_key, pl.name, pl.class, pl.active AS record_active,
                    ps.active AS shop_active, ps.active_mobile, ps.active_tablet
             FROM `' . $p . 'leoelements_product_list` pl
             LEFT JOIN `' . $p . 'leoelements_product_list_shop` ps ON ps.id_leoelements_product_list = pl.id_leoelements_product_list AND ps.id_shop = ' . $idShop . '
             ORDER BY pl.id_leoelements_product_list ASC'
        );
        foreach ($templateRows as $row) {
            $key = $row['plist_key'];
            $themeFile = $theme['dir'] . '/modules/leoelements/views/templates/front/products/' . $key . '.tpl';
            $moduleFile = _PS_MODULE_DIR_ . 'leoelements/views/templates/front/products/' . $key . '.tpl';
            $usage = array();
            foreach ($contentRefs as $ref) {
                if (isset($ref['source_pl']) && $ref['source_pl'] === $key) {
                    $usage[] = $ref;
                }
            }
            $templates[] = array(
                'id' => (int) $row['id'],
                'plistKey' => $key,
                'name' => $row['name'],
                'class' => $row['class'],
                'recordActive' => $row['record_active'] === null ? null : ((int) $row['record_active'] === 1),
                'shopActive' => $row['shop_active'] === null ? null : ((int) $row['shop_active'] === 1),
                'activeMobile' => $row['active_mobile'] === null ? null : ((int) $row['active_mobile'] === 1),
                'activeTablet' => $row['active_tablet'] === null ? null : ((int) $row['active_tablet'] === 1),
                'themeTemplate' => array(
                    'path' => $themeFile,
                    'exists' => is_file($themeFile),
                    'bytes' => is_file($themeFile) ? filesize($themeFile) : null,
                ),
                'moduleTemplate' => array(
                    'path' => $moduleFile,
                    'exists' => is_file($moduleFile),
                ),
                'usage' => $usage,
            );
        }
    }

    // Home category + category options.
    $homeId = (int) Configuration::get('PS_HOME_CATEGORY');
    $homeName = $db->getValue(
        'SELECT cl.name FROM `' . $p . 'category_lang` cl WHERE cl.id_category = ' . $homeId . ' AND cl.id_lang = ' . $idLang . ' AND cl.id_shop = ' . $idShop
    );
    $homeCategory = array(
        'id' => $homeId,
        'optionKey' => '0_' . $homeId,
        'name' => $homeName,
        'sourceValue' => 'c',
    );

    // Module data available for binding.
    $menuGroups = array();
    if (leo_runtime_table_exists($p . 'btmegamenu_group')) {
        $menuGroups = leo_runtime_fetch_simple(
            'SELECT g.id_btmegamenu_group AS id, g.id_shop, g.active, g.randkey, gl.title
             FROM `' . $p . 'btmegamenu_group` g
             LEFT JOIN `' . $p . 'btmegamenu_group_lang` gl ON gl.id_btmegamenu_group = g.id_btmegamenu_group AND gl.id_lang = ' . $idLang . '
             WHERE g.id_shop = ' . $idShop . ' ORDER BY g.id_btmegamenu_group ASC'
        );
    }
    $slideshowGroups = array();
    if (leo_runtime_table_exists($p . 'leoslideshow_groups')) {
        $slideshowGroups = leo_runtime_fetch_simple(
            'SELECT id_leoslideshow_groups AS id, title, hook, active, randkey FROM `' . $p . 'leoslideshow_groups`
             WHERE id_shop = ' . $idShop . ' ORDER BY id_leoslideshow_groups ASC'
        );
        foreach ($slideshowGroups as &$group) {
            $group['slideCount'] = (int) $db->getValue(
                'SELECT COUNT(*) FROM `' . $p . 'leoslideshow_slides` WHERE id_group = ' . (int) $group['id']
            );
        }
        unset($group);
    }
    $blogData = array('available' => isset($moduleMap['leoblog']) && $moduleMap['leoblog']['active'], 'categories' => array(), 'postCount' => 0);
    if (leo_runtime_table_exists($p . 'leoblogcat') && leo_runtime_table_exists($p . 'leoblogcat_lang')) {
        $blogData['categories'] = leo_runtime_fetch_simple(
            'SELECT c.id_leoblogcat AS id, c.active, cl.title, cl.link_rewrite
             FROM `' . $p . 'leoblogcat` c
             LEFT JOIN `' . $p . 'leoblogcat_lang` cl ON cl.id_leoblogcat = c.id_leoblogcat AND cl.id_lang = ' . $idLang . '
             ORDER BY c.id_leoblogcat ASC'
        );
    }
    if (leo_runtime_table_exists($p . 'leoblog_blog')) {
        $blogData['postCount'] = (int) $db->getValue('SELECT COUNT(*) FROM `' . $p . 'leoblog_blog`');
    }

    return array(
        'schemaVersion' => 1,
        'generatedAt' => gmdate('c'),
        'prestashop' => array(
            'version' => _PS_VERSION_,
            'root' => _PS_ROOT_DIR_,
            'baseUrl' => $shop['url'],
        ),
        'shop' => $shop,
        'theme' => $theme,
        'language' => $language,
        'modules' => $moduleMap,
        'profiles' => $profiles,
        'activeProfileIds' => $activeProfileIds,
        'selectedProfileId' => $selectedProfile,
        'contents' => array_values($contentsById),
        'widgets' => array('error' => $widgetsError, 'types' => $widgets),
        'productListTemplates' => $templates,
        'productRefs' => $contentRefs,
        'homeCategory' => $homeCategory,
        'menuGroups' => $menuGroups,
        'slideshowGroups' => $slideshowGroups,
        'blog' => $blogData,
        'config' => array(
            'PS_VERSION' => _PS_VERSION_,
            'PS_LANG_DEFAULT' => Configuration::get('PS_LANG_DEFAULT'),
            'PS_SHOP_DEFAULT' => Configuration::get('PS_SHOP_DEFAULT'),
            'PS_HOME_CATEGORY' => Configuration::get('PS_HOME_CATEGORY'),
            'PS_SSL_ENABLED' => Configuration::get('PS_SSL_ENABLED'),
        ),
    );
});

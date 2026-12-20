<?php
require_once __DIR__ . '/bootstrap.php';

/**
 * Module data bridge for menu, slideshow and blog.
 * - inspect/list: read-only
 * - apply: create a new slideshow group+slides or a new menu group+items, default language only.
 * Dry-run is the default; pass --apply only after the user confirmed the data plan.
 */

function leo_modules_inspect()
{
    $db = Db::getInstance();
    $p = _DB_PREFIX_;
    $idShop = (int) Context::getContext()->shop->id;
    $idLang = (int) Context::getContext()->language->id;
    $out = array();

    $menuGroups = array();
    if ($db->executeS("SHOW TABLES LIKE '" . $p . "btmegamenu_group'")) {
        $groups = $db->executeS(
            'SELECT g.id_btmegamenu_group AS id, g.id_shop, g.hook, g.position, g.active, g.randkey, gl.title
             FROM `' . $p . 'btmegamenu_group` g
             LEFT JOIN `' . $p . 'btmegamenu_group_lang` gl ON gl.id_btmegamenu_group = g.id_btmegamenu_group AND gl.id_lang = ' . $idLang . '
             WHERE g.id_shop = ' . $idShop . ' ORDER BY g.id_btmegamenu_group ASC'
        );
        foreach ($groups as $group) {
            $group['itemCount'] = (int) $db->getValue('SELECT COUNT(*) FROM `' . $p . 'btmegamenu` WHERE id_group = ' . (int) $group['id']);
            $group['items'] = $db->executeS(
                'SELECT m.id_btmegamenu AS id, m.id_parent, m.is_group, m.type, m.item, m.active, m.position, m.level_depth, ml.title, ml.url
                 FROM `' . $p . 'btmegamenu` m
                 LEFT JOIN `' . $p . 'btmegamenu_lang` ml ON ml.id_btmegamenu = m.id_btmegamenu AND ml.id_lang = ' . $idLang . '
                 WHERE m.id_group = ' . (int) $group['id'] . ' ORDER BY m.level_depth ASC, m.position ASC LIMIT 100'
            );
            $menuGroups[] = $group;
        }
    }
    $out['menu'] = array('available' => !empty($db->executeS("SHOW TABLES LIKE '" . $p . "btmegamenu_group'")), 'groups' => $menuGroups);

    $slideshowGroups = array();
    if ($db->executeS("SHOW TABLES LIKE '" . $p . "leoslideshow_groups'")) {
        $groups = $db->executeS(
            'SELECT id_leoslideshow_groups AS id, title, id_shop, hook, active, randkey FROM `' . $p . 'leoslideshow_groups` WHERE id_shop = ' . $idShop . ' ORDER BY id_leoslideshow_groups ASC'
        );
        foreach ($groups as $group) {
            $slides = $db->executeS(
                'SELECT s.id_leoslideshow_slides AS id, s.position, s.active, sl.title, sl.image
                 FROM `' . $p . 'leoslideshow_slides` s
                 LEFT JOIN `' . $p . 'leoslideshow_slides_lang` sl ON sl.id_leoslideshow_slides = s.id_leoslideshow_slides AND sl.id_lang = ' . $idLang . '
                 WHERE s.id_group = ' . (int) $group['id'] . ' ORDER BY s.position ASC'
            );
            $group['slides'] = $slides;
            $slideshowGroups[] = $group;
        }
    }
    $out['slideshow'] = array('available' => !empty($db->executeS("SHOW TABLES LIKE '" . $p . "leoslideshow_groups'")), 'groups' => $slideshowGroups);

    $blog = array('available' => Module::isEnabled('leoblog'), 'categories' => array(), 'postCount' => 0);
    if ($db->executeS("SHOW TABLES LIKE '" . $p . "leoblogcat'")) {
        $blog['categories'] = $db->executeS(
            'SELECT c.id_leoblogcat AS id, c.active, c.id_parent, cl.title, cl.link_rewrite
             FROM `' . $p . 'leoblogcat` c
             LEFT JOIN `' . $p . 'leoblogcat_lang` cl ON cl.id_leoblogcat = c.id_leoblogcat AND cl.id_lang = ' . $idLang . '
             ORDER BY c.id_leoblogcat ASC'
        );
    }
    if ($db->executeS("SHOW TABLES LIKE '" . $p . "leoblog_blog'")) {
        $blog['postCount'] = (int) $db->getValue('SELECT COUNT(*) FROM `' . $p . 'leoblog_blog`');
    }
    $out['blog'] = $blog;
    return $out;
}

function leo_modules_create_slideshow($plan, $apply)
{
    include_once _PS_MODULE_DIR_ . 'leoslideshow/libs/Helper.php';
    require_once _PS_MODULE_DIR_ . 'leoslideshow/classes/LeoSlideshowGroup.php';
    require_once _PS_MODULE_DIR_ . 'leoslideshow/classes/LeoSlideshowSlide.php';
    $idShop = (int) Context::getContext()->shop->id;
    $idLang = leo_ui_kit_default_lang();
    $groupPlan = isset($plan['group']) && is_array($plan['group']) ? $plan['group'] : array();
    $title = isset($groupPlan['title']) ? trim((string) $groupPlan['title']) : '';
    if ($title === '') {
        leo_ui_kit_error('Slideshow plan requires group.title.');
    }
    if (empty($plan['slides']) || !is_array($plan['slides'])) {
        leo_ui_kit_error('Slideshow plan requires a non-empty slides array.');
    }
    $groupParams = isset($groupPlan['params']) && is_array($groupPlan['params']) ? $groupPlan['params'] : array();
    $slides = array_values($plan['slides']);
    foreach ($slides as $i => $slide) {
        if (!is_array($slide) || empty($slide['title']) || empty($slide['image_url'])) {
            leo_ui_kit_error("Slide #{$i} requires title and image_url.");
        }
        if (!preg_match('#^https?://#i', $slide['image_url'])) {
            leo_ui_kit_error("Slide #{$i} image_url must be a public http(s) URL.");
        }
    }
    $result = array(
        'dryRun' => !$apply,
        'scope' => 'slideshow',
        'groupTitle' => $title,
        'slideCount' => count($slides),
        'slides' => array_map(function ($s, $i) {
            return array('index' => $i, 'title' => $s['title'], 'image_url' => $s['image_url']);
        }, $slides, array_keys($slides)),
    );
    if (!$apply) {
        $result['message'] = 'Dry run only. Re-run with --apply after the user confirmed this slideshow data plan.';
        return $result;
    }
    $db = Db::getInstance();
    $existing = (int) $db->getValue('SELECT id_leoslideshow_groups FROM `' . _DB_PREFIX_ . 'leoslideshow_groups` WHERE title = "' . pSQL($title) . '" AND id_shop = ' . $idShop);
    if ($existing) {
        leo_ui_kit_error("A slideshow group titled \"{$title}\" already exists for this shop (#{$existing}). Use a new title instead of overwriting existing data.");
    }
    $group = new LeoSlideshowGroup();
    $group->title = $title;
    $group->active = isset($groupPlan['active']) ? (int) $groupPlan['active'] : 1;
    $group->hook = isset($groupPlan['hook']) ? (string) $groupPlan['hook'] : '';
    $group->id_shop = $idShop;
    $group->active_ap = isset($groupPlan['active_ap']) ? (int) $groupPlan['active_ap'] : 1;
    $group->params = base64_encode(json_encode($groupParams, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    $group->randkey = LeoSlideshowHelper::genKey();
    if (!$group->add()) {
        leo_ui_kit_error('Could not create slideshow group: ' . Db::getInstance()->getMsgError());
    }
    $groupId = (int) $group->id;
    $slideIds = array();
    foreach ($slides as $position => $slideData) {
        $slide = new LeoSlideshowSlide(null, $idLang, $idShop);
        $slide->id_group = $groupId;
        $slide->position = isset($slideData['position']) ? (int) $slideData['position'] : $position;
        $slide->active = isset($slideData['active']) ? (int) $slideData['active'] : 1;
        $slideParams = isset($slideData['params']) && is_array($slideData['params']) ? $slideData['params'] : array();
        $slideParams = array_merge(array(
            'delay' => '7000',
            'group_id' => (string) $groupId,
            'enable_link' => '0',
            'target' => 'same',
            'start_date_time' => '',
            'end_date_time' => '',
            'bullet_class' => '',
        ), $slideParams);
        $slide->params = base64_encode(json_encode($slideParams, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        $slide->title = array($idLang => (string) $slideData['title']);
        $slide->link = array($idLang => isset($slideData['link']) ? (string) $slideData['link'] : '');
        $slide->image = array($idLang => (string) $slideData['image_url']);
        $slide->thumbnail = array($idLang => isset($slideData['thumbnail_url']) ? (string) $slideData['thumbnail_url'] : '');
        $video = isset($slideData['video']) && is_array($slideData['video']) ? $slideData['video'] : array();
        $video = array_merge(array(
            'usevideo' => '0', 'videoid' => '', 'videoauto' => '0', 'background_color' => '', 'bullet_description' => '',
        ), $video);
        $slide->video = array($idLang => base64_encode(json_encode($video, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)));
        $layers = array();
        if (isset($slideData['layers']) && is_array($slideData['layers'])) {
            $layers = $slideData['layers'];
        } elseif (!empty($slideData['layer_html'])) {
            $layers = array(array(
                'layer_video_type' => 'youtube',
                'layer_video_id' => '',
                'layer_video_height' => '200',
                'layer_video_width' => '300',
                'layer_video_thumb' => '',
                'layer_id' => '1_1',
                'layer_content' => '',
                'layer_type' => 'text',
                'layer_status' => '1',
                'layer_class' => '',
                'layer_caption' => $slideData['layer_html'],
                'layer_font_size' => '',
                'layer_background_color' => '',
                'layer_color' => '',
                'layer_link' => '',
                'layer_target' => 'same',
                'layer_top' => '319',
                'layer_left' => '343',
                'layer_transition' => 'fade',
                'time_start' => null,
            ));
        }
        $slide->layersparams = array($idLang => base64_encode(json_encode($layers, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)));
        if (!$slide->add()) {
            leo_ui_kit_error("Could not create slide #{$position}: " . Db::getInstance()->getMsgError());
        }
        $slideIds[] = (int) $slide->id;
    }
    $rows = $db->executeS('SELECT id_group FROM `' . _DB_PREFIX_ . 'leoslideshow_slides` WHERE id_leoslideshow_slides IN (' . implode(',', $slideIds) . ')');
    foreach ($rows as $row) {
        if ((int) $row['id_group'] !== $groupId) {
            leo_ui_kit_error('Slideshow verification failed: slide group mismatch.');
        }
    }
    if (method_exists('Cache', 'clean')) {
        Cache::clean('*');
    }
    return array_merge($result, array(
        'applied' => true,
        'dryRun' => false,
        'groupId' => $groupId,
        'randkey' => $group->randkey,
        'slideIds' => $slideIds,
        'verified' => count($slideIds) === count($slides),
        'message' => 'Slideshow group and slides created for the default language. Bind this randkey via source__desktop/tablet/mobile, then verify the frontend.',
    ));
}

function leo_modules_create_menu($plan, $apply)
{
    include_once _PS_MODULE_DIR_ . 'leobootstrapmenu/libs/Helper.php';
    include_once _PS_MODULE_DIR_ . 'leobootstrapmenu/classes/BtmegamenuGroup.php';
    include_once _PS_MODULE_DIR_ . 'leobootstrapmenu/classes/Btmegamenu.php';
    $idShop = (int) Context::getContext()->shop->id;
    $idLang = leo_ui_kit_default_lang();
    $groupPlan = isset($plan['group']) && is_array($plan['group']) ? $plan['group'] : array();
    $title = isset($groupPlan['title']) ? trim((string) $groupPlan['title']) : '';
    if ($title === '') {
        leo_ui_kit_error('Menu plan requires group.title.');
    }
    $items = isset($plan['items']) && is_array($plan['items']) ? array_values($plan['items']) : array();
    if (!$items) {
        leo_ui_kit_error('Menu plan requires a non-empty items array.');
    }
    $result = array(
        'dryRun' => !$apply,
        'scope' => 'menu',
        'groupTitle' => $title,
        'itemCount' => count($items),
        'items' => array_map(function ($it) {
            return array('ref' => $it['ref'] ?? null, 'title' => $it['title'] ?? null, 'type' => $it['type'] ?? null, 'item' => $it['item'] ?? null, 'parent' => $it['parent'] ?? null);
        }, $items),
    );
    if (!$apply) {
        $result['message'] = 'Dry run only. Re-run with --apply after the user confirmed this menu data plan.';
        return $result;
    }
    $db = Db::getInstance();
    $existing = (int) $db->getValue('SELECT id_btmegamenu_group FROM `' . _DB_PREFIX_ . 'btmegamenu_group` WHERE id_shop = ' . $idShop . ' AND randkey = "' . pSQL(isset($groupPlan['randkey']) ? $groupPlan['randkey'] : '__none__') . '"');
    if ($existing) {
        leo_ui_kit_error("Menu group randkey already exists (#{$existing}); refusing to overwrite an existing group.");
    }
    $existingTitle = (int) $db->getValue(
        'SELECT g.id_btmegamenu_group FROM `' . _DB_PREFIX_ . 'btmegamenu_group` g
         INNER JOIN `' . _DB_PREFIX_ . 'btmegamenu_group_lang` gl ON gl.id_btmegamenu_group = g.id_btmegamenu_group
         WHERE g.id_shop = ' . $idShop . ' AND gl.id_lang = ' . $idLang . ' AND gl.title = "' . pSQL($title) . '"'
    );
    if ($existingTitle) {
        leo_ui_kit_error("A menu group titled \"{$title}\" already exists for this shop (#{$existingTitle}). Use a new title instead of duplicating existing data.");
    }
    $group = new BtmegamenuGroup(null, $idLang, $idShop);
    $group->id_shop = $idShop;
    $group->active = isset($groupPlan['active']) ? (int) $groupPlan['active'] : 1;
    $group->hook = isset($groupPlan['hook']) ? (string) $groupPlan['hook'] : '';
    $group->position = isset($groupPlan['position']) ? (int) $groupPlan['position'] : 0;
    $group->active_ap = isset($groupPlan['active_ap']) ? (int) $groupPlan['active_ap'] : 0;
    $group->form_id = isset($groupPlan['form_id']) ? (string) $groupPlan['form_id'] : '';
    $groupParams = isset($groupPlan['params']) && is_array($groupPlan['params']) ? $groupPlan['params'] : array();
    $encoded = method_exists('LeoBtmegamenuHelper', 'base64Encode')
        ? LeoBtmegamenuHelper::base64Encode(json_encode($groupParams, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES))
        : base64_encode(json_encode($groupParams, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    $group->params = $encoded;
    $group->randkey = LeoBtmegamenuHelper::genKey();
    $group->title = array($idLang => $title);
    $group->title_fo = array($idLang => isset($groupPlan['title_fo']) ? (string) $groupPlan['title_fo'] : '');
    if (!$group->add()) {
        leo_ui_kit_error('Could not create menu group: ' . Db::getInstance()->getMsgError());
    }
    $groupId = (int) $group->id;
    $created = array();
    $map = array();
    foreach ($items as $index => $itemPlan) {
        if (!is_array($itemPlan) || empty($itemPlan['title']) || empty($itemPlan['type'])) {
            leo_ui_kit_error("Menu item #{$index} requires title and type.");
        }
        $parentRef = isset($itemPlan['parent']) ? $itemPlan['parent'] : null;
        $parentId = 0;
        if ($parentRef !== null && $parentRef !== '' && $parentRef !== 0) {
            if (!isset($map[$parentRef])) {
                leo_ui_kit_error("Menu item #{$index} references unknown parent ref \"{$parentRef}\". Parents must be listed before children.");
            }
            $parentId = $map[$parentRef];
        }
        $menu = new Btmegamenu(null, $idLang, $idShop);
        $menu->id_group = $groupId;
        $menu->id_parent = $parentId;
        $menu->is_group = 0;
        $menu->image = '';
        $menu->width = '';
        $menu->submenu_width = '';
        $menu->submenu_colum_width = '';
        $menu->item = isset($itemPlan['item']) ? (string) $itemPlan['item'] : '';
        $menu->item_parameter = '';
        $menu->colums = isset($itemPlan['colums']) ? (int) $itemPlan['colums'] : 1;
        $menu->type = (string) $itemPlan['type'];
        $menu->is_content = 0;
        $menu->show_title = isset($itemPlan['show_title']) ? (int) $itemPlan['show_title'] : 1;
        $menu->is_cattree = 1;
        $menu->active = isset($itemPlan['active']) ? (int) $itemPlan['active'] : 1;
        $menu->position = isset($itemPlan['position']) ? (int) $itemPlan['position'] : $index;
        $menu->show_sub = 0;
        $menu->target = isset($itemPlan['target']) ? (string) $itemPlan['target'] : '_self';
        $menu->privacy = 0;
        $menu->position_type = '';
        $menu->menu_class = isset($itemPlan['menu_class']) ? (string) $itemPlan['menu_class'] : '';
        $menu->icon_class = isset($itemPlan['icon_class']) ? (string) $itemPlan['icon_class'] : '';
        $menu->content = '';
        $menu->submenu_content = '';
        $menu->level = 0;
        $menu->left = 0;
        $menu->right = 0;
        $menu->sub_with = '';
        $menu->groupBox = 'all';
        $menu->params_widget = '';
        $menu->submenu_catids = '';
        $menu->title = array($idLang => (string) $itemPlan['title']);
        $menu->text = array($idLang => isset($itemPlan['text']) ? (string) $itemPlan['text'] : '');
        $menu->url = array($idLang => isset($itemPlan['url']) ? (string) $itemPlan['url'] : '');
        $menu->content_text = array($idLang => '');
        if (!$menu->add()) {
            leo_ui_kit_error("Could not create menu item #{$index}: " . Db::getInstance()->getMsgError());
        }
        $created[] = array('ref' => $itemPlan['ref'] ?? null, 'id' => (int) $menu->id, 'title' => $itemPlan['title'], 'parentId' => $parentId);
        if (!empty($itemPlan['ref'])) {
            $map[$itemPlan['ref']] = (int) $menu->id;
        }
    }
    $itemCount = (int) $db->getValue('SELECT COUNT(*) FROM `' . _DB_PREFIX_ . 'btmegamenu` WHERE id_group = ' . $groupId);
    if ($itemCount !== count($items)) {
        leo_ui_kit_error("Menu verification failed: expected " . count($items) . " items, found {$itemCount}.");
    }
    $module = Module::getInstanceByName('leobootstrapmenu');
    if ($module && method_exists($module, 'clearCache')) {
        $module->clearCache();
    }
    if (method_exists('Cache', 'clean')) {
        Cache::clean('*');
    }
    return array_merge($result, array(
        'applied' => true,
        'dryRun' => false,
        'groupId' => $groupId,
        'randkey' => $group->randkey,
        'items' => $created,
        'verified' => true,
        'message' => 'Menu group and items created for the default language. Bind this randkey via LeoBootstrapmenu.source, then verify the frontend.',
    ));
}

leo_ui_kit_run(function () {
    $action = leo_ui_kit_arg('action', 'inspect');
    if ($action === 'inspect' || $action === 'list') {
        return leo_modules_inspect();
    }
    if ($action === 'apply') {
        $planPath = leo_ui_kit_arg('plan');
        if (!$planPath || !is_file($planPath)) {
            leo_ui_kit_error('modules apply requires --plan=<module-plan.json>.');
        }
        $plan = json_decode(file_get_contents($planPath), true);
        if (!is_array($plan)) {
            leo_ui_kit_error('Module plan is not valid JSON.');
        }
        $scope = isset($plan['scope']) ? $plan['scope'] : '';
        $apply = leo_ui_kit_bool_arg('apply', false);
        if ($scope === 'slideshow') {
            return leo_modules_create_slideshow($plan, $apply);
        }
        if ($scope === 'menu') {
            return leo_modules_create_menu($plan, $apply);
        }
        if ($scope === 'blog') {
            leo_ui_kit_error('Blog automation only inspects/selects existing leoblog data. Create posts/categories in the module admin with real content, then bind them via LeoBlog.');
        }
        leo_ui_kit_error("Unknown module plan scope \"{$scope}\". Use slideshow, menu or blog.");
    }
    leo_ui_kit_error("Unknown modules action \"{$action}\". Use inspect or apply.");
});

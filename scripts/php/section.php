<?php
require_once __DIR__ . '/bootstrap.php';

/**
 * Apply or restore exactly one top-level section in a Leo Elements content row.
 * Uses LeoElementsContentsModel (the module's own model/save path) and only writes
 * the target shop's default-language row. Dry-run is the default.
 */

function leo_section_json_encode($value)
{
    return json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

function leo_section_json_decode($content)
{
    $str = (string) $content;
    if ($str === '') {
        return array();
    }
    $tree = json_decode($str, true);
    if (json_last_error() !== JSON_ERROR_NONE) {
        throw new RuntimeException('Content is not valid JSON: ' . json_last_error_msg());
    }
    if (!is_array($tree)) {
        throw new RuntimeException('Content JSON must be an array of top-level sections.');
    }
    return $tree;
}

function leo_section_profile_hooks($idShop, $idLang, $idProfile)
{
    $db = Db::getInstance();
    $p = _DB_PREFIX_;
    $profile = $db->getRow(
        'SELECT p.id_leoelements_profiles AS id, p.name, p.profile_key, p.header, p.content, p.footer, p.product, p.params
         FROM `' . $p . 'leoelements_profiles` p
         INNER JOIN `' . $p . 'leoelements_profiles_shop` ps ON ps.id_leoelements_profiles = p.id_leoelements_profiles AND ps.id_shop = ' . (int) $idShop . '
         WHERE p.id_leoelements_profiles = ' . (int) $idProfile
    );
    if (!$profile) {
        throw new RuntimeException("Profile {$idProfile} was not found for shop {$idShop}.");
    }
    $positions = array();
    foreach ($db->executeS('SELECT position_key, params FROM `' . $p . 'leoelements_positions`') as $row) {
        $params = json_decode((string) $row['params'], true);
        $positions[$row['position_key']] = is_array($params) ? $params : array();
    }
    $hooks = array();
    foreach (array('header', 'content', 'footer', 'product') as $field) {
        $key = isset($profile[$field]) ? $profile[$field] : '';
        if ($key && isset($positions[$key])) {
            foreach ($positions[$key] as $hook => $contentKey) {
                if ($contentKey && $contentKey !== '0') {
                    $hooks[$hook] = $contentKey;
                }
            }
        }
    }
    $params = json_decode((string) $profile['params'], true);
    if (is_array($params)) {
        foreach ($params as $key => $value) {
            if (preg_match('/^(display[A-Za-z0-9]+)_(position[A-Za-z0-9]+)$/', $key, $m) && $value && $value !== '0' && !isset($hooks[$m[1]])) {
                $hooks[$m[1]] = $value;
            }
        }
    }
    return array('profile' => $profile, 'hooks' => $hooks);
}

function leo_section_lang_snapshot($idPost)
{
    $db = Db::getInstance();
    $rows = $db->executeS(
        'SELECT id_lang, content, content_autosave FROM `' . _DB_PREFIX_ . 'leoelements_contents_lang`
         WHERE id_leoelements_contents = ' . (int) $idPost . ' ORDER BY id_lang ASC'
    );
    $out = array();
    foreach ($rows as $row) {
        $out[(int) $row['id_lang']] = array(
            'contentHash' => $row['content'] === null ? null : leo_ui_kit_sha($row['content']),
            'autosaveHash' => $row['content_autosave'] === null ? null : leo_ui_kit_sha($row['content_autosave']),
            'contentLen' => $row['content'] === null ? 0 : strlen($row['content']),
        );
    }
    return $out;
}

function leo_section_clear_cache($idPost, $idLang)
{
    $db = Db::getInstance();
    $messages = array();
    try {
        $db->delete('leoelements_meta', 'id = ' . (int) $idPost . " AND name = '_elementor_css_id_lang_" . (int) $idLang . "'");
        $messages[] = 'Deleted leoelements_meta CSS cache for content ' . $idPost . ' language ' . $idLang;
    } catch (Throwable $e) {
        $messages[] = 'Cache meta delete warning: ' . $e->getMessage();
    }
    try {
        if (method_exists('Tools', 'clearSmartyCache')) {
            Tools::clearSmartyCache();
            $messages[] = 'Smarty cache cleared';
        }
    } catch (Throwable $e) {
        $messages[] = 'Smarty cache warning: ' . $e->getMessage();
    }
    try {
        if (method_exists('Cache', 'clean')) {
            Cache::clean('*');
            $messages[] = 'PrestaShop Cache::clean("*") called';
        }
    } catch (Throwable $e) {
        $messages[] = 'PrestaShop cache warning: ' . $e->getMessage();
    }
    return $messages;
}

function leo_section_write($idPost, $idLang, $idShop, $newTree, $backupDir, $meta = array())
{
    require_once _PS_MODULE_DIR_ . 'leoelements/classes/LeoElementsContentsModel.php';
    require_once _PS_MODULE_DIR_ . 'leoelements/classes/LeoElementsRevisions.php';

    $db = Db::getInstance();
    $p = _DB_PREFIX_;
    $row = $db->getRow(
        'SELECT c.id_leoelements_contents AS id, c.content_key, c.hook, c.name, cl.content, cl.content_autosave
         FROM `' . $p . 'leoelements_contents` c
         INNER JOIN `' . $p . 'leoelements_contents_lang` cl ON cl.id_leoelements_contents = c.id_leoelements_contents AND cl.id_lang = ' . (int) $idLang . '
         WHERE c.id_leoelements_contents = ' . (int) $idPost
    );
    if (!$row) {
        throw new RuntimeException("Content {$idPost} language {$idLang} was not found.");
    }
    $oldContent = (string) $row['content'];
    $oldHash = leo_ui_kit_sha($oldContent);
    $newJson = leo_section_json_encode($newTree);
    $newHash = leo_ui_kit_sha($newJson);
    $beforeLangs = leo_section_lang_snapshot($idPost);

    if (!$backupDir) {
        $backupDir = _PS_ROOT_DIR_ . '/tmp/leo-ui-kit/backups';
    }
    if (!is_dir($backupDir) && !mkdir($backupDir, 0775, true) && !is_dir($backupDir)) {
        throw new RuntimeException("Cannot create backup directory {$backupDir}");
    }
    $backupFile = rtrim($backupDir, '/\\') . '/content-' . (int) $idPost . '-lang-' . (int) $idLang . '-' . gmdate('Ymd\THis\Z') . '.json';
    $backup = array(
        'kind' => 'leo-ui-kit.section-backup',
        'schemaVersion' => 1,
        'createdAt' => gmdate('c'),
        'idPost' => (int) $idPost,
        'idLang' => (int) $idLang,
        'idShop' => (int) $idShop,
        'contentKey' => $row['content_key'],
        'hook' => $row['hook'],
        'name' => $row['name'],
        'contentHash' => $oldHash,
        'content' => $oldContent,
        'contentAutosave' => $row['content_autosave'],
        'otherLanguages' => $beforeLangs,
        'meta' => $meta,
    );
    if (file_put_contents($backupFile, json_encode($backup, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)) === false) {
        throw new RuntimeException("Cannot write backup file {$backupFile}");
    }

    // Revision, mirroring Documents_Manager::ajax_save().
    $revisionId = null;
    if ($oldContent !== '') {
        $lastRevision = $db->getValue(
            'SELECT content FROM `' . $p . 'leoelements_revisions` WHERE id_post = ' . (int) $idPost . ' AND id_lang = ' . (int) $idLang . ' ORDER BY date_add DESC, id_leoelements_revisions DESC'
        );
        if ($lastRevision !== $oldContent) {
            // Older installations may not have the optional AI snapshot column yet.
            if (isset(LeoElementsRevisions::$definition['fields']['ai_snapshot'])) {
                $aiSnapshotColumn = $db->executeS(
                    'SHOW COLUMNS FROM `' . $p . 'leoelements_revisions` LIKE \'ai_snapshot\''
                );
                if (!$aiSnapshotColumn) {
                    unset(LeoElementsRevisions::$definition['fields']['ai_snapshot']);
                }
            }
            $revision = new LeoElementsRevisions();
            $revision->id_post = (int) $idPost;
            $revision->id_lang = (int) $idLang;
            $revision->id_employee = 0;
            $revision->content = $oldContent;
            $revision->page_settings = json_encode(array());
            if (!$revision->add()) {
                throw new RuntimeException('Could not create a revision for the previous content.');
            }
            $revisionId = (int) $revision->id;
        }
    }

    $post = new LeoElementsContentsModel((int) $idPost, (int) $idLang, (int) $idShop);
    if (!Validate::isLoadedObject($post)) {
        throw new RuntimeException("Could not load LeoElementsContentsModel {$idPost} for lang {$idLang} shop {$idShop}.");
    }
    if ((string) $post->content !== $oldContent) {
        throw new RuntimeException('Model content no longer matches the checked content; aborting write.');
    }
    $post->content = $newJson;
    $post->content_autosave = $newJson;
    if (!$post->save()) {
        throw new RuntimeException('LeoElementsContentsModel->save() failed.');
    }

    // Read back and verify scope.
    $afterRow = $db->getRow(
        'SELECT content, content_autosave FROM `' . $p . 'leoelements_contents_lang` WHERE id_leoelements_contents = ' . (int) $idPost . ' AND id_lang = ' . (int) $idLang
    );
    if (!$afterRow || (string) $afterRow['content'] !== $newJson) {
        throw new RuntimeException('Read-back verification failed: stored content does not equal the new JSON.');
    }
    $afterLangs = leo_section_lang_snapshot($idPost);
    foreach ($beforeLangs as $langId => $before) {
        if ((int) $langId === (int) $idLang) {
            continue;
        }
        if (!isset($afterLangs[$langId]) || $afterLangs[$langId]['contentHash'] !== $before['contentHash'] || $afterLangs[$langId]['autosaveHash'] !== $before['autosaveHash']) {
            throw new RuntimeException("Scope verification failed: language {$langId} changed during a write to language {$idLang}.");
        }
    }
    foreach ($afterLangs as $langId => $after) {
        if ((int) $langId !== (int) $idLang) {
            if (!isset($beforeLangs[$langId])) {
                throw new RuntimeException("Scope verification failed: unexpected language row {$langId} appeared.");
            }
        }
    }
    if ($afterLangs[(int) $idLang]['contentHash'] !== $newHash) {
        throw new RuntimeException('Stored content hash does not match the expected new hash.');
    }
    $cacheMessages = leo_section_clear_cache($idPost, $idLang);

    return array(
        'backupPath' => $backupFile,
        'revisionId' => $revisionId,
        'beforeHash' => $oldHash,
        'afterHash' => $newHash,
        'writtenLanguages' => array((int) $idLang),
        'otherLanguagesUnchanged' => true,
        'languageRows' => $afterLangs,
        'cache' => $cacheMessages,
    );
}

function leo_section_apply()
{
    $planPath = leo_ui_kit_arg('plan');
    if (!$planPath || !is_file($planPath)) {
        leo_ui_kit_error('section apply requires --plan=<blueprint.json>.');
    }
    $blueprint = json_decode(file_get_contents($planPath), true);
    if (!is_array($blueprint)) {
        leo_ui_kit_error('Blueprint JSON is invalid.');
    }
    $apply = leo_ui_kit_bool_arg('apply', false);
    $backupDir = leo_ui_kit_arg('backup-dir', null);
    $target = isset($blueprint['target']) && is_array($blueprint['target']) ? $blueprint['target'] : array();
    $section = isset($blueprint['section']) ? $blueprint['section'] : null;
    if (is_array($section) && array_keys($section) === range(0, count($section) - 1)) {
        if (count($section) !== 1) {
            leo_ui_kit_error('Blueprint must contain exactly one section.');
        }
        $section = $section[0];
    }
    if (!is_array($section) || !isset($section['elType']) || $section['elType'] !== 'section' || empty($section['id'])) {
        leo_ui_kit_error('Blueprint.section must be a top-level section object with id + elType="section".');
    }
    $idPost = (int) (isset($target['contentId']) ? $target['contentId'] : 0);
    $idLang = (int) (isset($target['idLang']) ? $target['idLang'] : 0);
    $idShop = (int) (isset($target['shopId']) ? $target['shopId'] : (isset($target['idShop']) ? $target['idShop'] : 0));
    $defaultLang = leo_ui_kit_default_lang();
    $contextShop = (int) Context::getContext()->shop->id;
    if ($idLang !== $defaultLang) {
        leo_ui_kit_error("Refusing to write language {$idLang}: only the default language ({$defaultLang}) may be written.");
    }
    if ($idShop !== $contextShop) {
        leo_ui_kit_error("Target shop {$idShop} does not match context shop {$contextShop}.");
    }
    $idProfile = (int) (isset($target['profileId']) ? $target['profileId'] : 0);
    $hook = isset($target['hook']) ? $target['hook'] : '';
    if ($idProfile <= 0 || !$hook) {
        leo_ui_kit_error('Blueprint target must include profileId and hook.');
    }
    $profileInfo = leo_section_profile_hooks($idShop, $idLang, $idProfile);
    if (!isset($profileInfo['hooks'][$hook])) {
        leo_ui_kit_error("Hook {$hook} is not mapped in profile {$idProfile}.");
    }
    $contentKey = $profileInfo['hooks'][$hook];
    $db = Db::getInstance();
    $p = _DB_PREFIX_;
    $row = $db->getRow(
        'SELECT c.id_leoelements_contents AS id, c.content_key, c.hook, cl.content
         FROM `' . $p . 'leoelements_contents` c
         INNER JOIN `' . $p . 'leoelements_contents_lang` cl ON cl.id_leoelements_contents = c.id_leoelements_contents AND cl.id_lang = ' . (int) $idLang . '
         WHERE c.id_leoelements_contents = ' . (int) $idPost
    );
    if (!$row) {
        leo_ui_kit_error("Content {$idPost} was not found for language {$idLang}.");
    }
    if ((string) $row['content_key'] !== (string) $contentKey) {
        leo_ui_kit_error("Content #{$idPost} key {$row['content_key']} does not match hook {$hook} mapping {$contentKey} in profile {$idProfile}.");
    }
    if (isset($target['contentKey']) && (string) $target['contentKey'] !== (string) $row['content_key']) {
        leo_ui_kit_error('Blueprint target.contentKey does not match the mapped content key.');
    }
    $oldContent = (string) $row['content'];
    $oldHash = leo_ui_kit_sha($oldContent);
    $baseHash = isset($target['baseContentHash']) ? (string) $target['baseContentHash'] : '';
    if ($baseHash === '') {
        leo_ui_kit_error('Blueprint target.baseContentHash is required.');
    }
    if ($baseHash !== $oldHash) {
        leo_ui_kit_error('Content changed since the blueprint was prepared (base hash mismatch). Re-run preflight and regenerate the blueprint.', array('expected' => $baseHash, 'actual' => $oldHash));
    }
    $tree = leo_section_json_decode($oldContent);
    $mode = isset($target['mode']) ? $target['mode'] : 'append';
    $targetSectionId = isset($target['targetSectionId']) ? (string) $target['targetSectionId'] : '';
    $newId = (string) $section['id'];
    $beforeCount = count($tree);
    $changedIndexes = array();
    $matchIndexes = array();
    foreach ($tree as $index => $existing) {
        if (isset($existing['id']) && (string) $existing['id'] === $targetSectionId && $targetSectionId !== '') {
            $matchIndexes[] = $index;
        }
    }
    if ($mode === 'append') {
        $tree[] = $section;
        $changedIndexes[] = count($tree) - 1;
    } elseif ($mode === 'replace' || $mode === 'insert-after' || $mode === 'insert-before') {
        if ($targetSectionId === '') {
            leo_ui_kit_error("Mode {$mode} requires target.targetSectionId.");
        }
        if (count($matchIndexes) !== 1) {
            leo_ui_kit_error("Target section \"{$targetSectionId}\" must exist exactly once in content {$idPost}; found " . count($matchIndexes) . '.');
        }
        $idx = $matchIndexes[0];
        if ($mode === 'replace') {
            $tree[$idx] = $section;
            $changedIndexes[] = $idx;
        } elseif ($mode === 'insert-after') {
            array_splice($tree, $idx + 1, 0, array($section));
            $changedIndexes[] = $idx + 1;
        } else {
            array_splice($tree, $idx, 0, array($section));
            $changedIndexes[] = $idx;
        }
    } else {
        leo_ui_kit_error("Unknown target.mode \"{$mode}\".");
    }
    // Validate uniqueness of the new section id among remaining top-level sections.
    $idCounts = array();
    foreach ($tree as $index => $existing) {
        if (!isset($existing['id'])) {
            continue;
        }
        $eid = (string) $existing['id'];
        $idCounts[$eid] = isset($idCounts[$eid]) ? $idCounts[$eid] + 1 : 1;
        if ($eid === $newId && $idCounts[$eid] > 1) {
            leo_ui_kit_error("New section id \"{$newId}\" duplicates another section in the resulting content.");
        }
    }
    // Confirm only one top-level section changed/inserted and all others are unchanged.
    $newJson = leo_section_json_encode($tree);
    $newTree = leo_section_json_decode($newJson);
    $afterCount = count($newTree);
    $expectedAfter = $mode === 'replace' ? $beforeCount : $beforeCount + 1;
    if ($afterCount !== $expectedAfter) {
        leo_ui_kit_error("Unexpected section count after patch: {$beforeCount} -> {$afterCount}.");
    }
    $simplified = array(
        'dryRun' => !$apply,
        'mode' => $mode,
        'target' => array(
            'profileId' => $idProfile,
            'profileName' => $profileInfo['profile']['name'],
            'hook' => $hook,
            'contentId' => $idPost,
            'contentKey' => $row['content_key'],
            'idLang' => $idLang,
            'idShop' => $idShop,
        ),
        'sectionId' => $newId,
        'beforeCount' => $beforeCount,
        'afterCount' => $afterCount,
        'changedIndexes' => $changedIndexes,
        'beforeHash' => $oldHash,
        'afterHash' => leo_ui_kit_sha($newJson),
        'beforeLength' => strlen($oldContent),
        'afterLength' => strlen($newJson),
        'targetSectionId' => $targetSectionId ?: null,
    );
    if (!$apply) {
        $simplified['message'] = 'Dry run only. Nothing was written. Re-run with --apply to save this exact patch.';
        return $simplified;
    }
    $write = leo_section_write($idPost, $idLang, $idShop, $newTree, $backupDir, array(
        'blueprint' => $planPath,
        'mode' => $mode,
        'sectionId' => $newId,
        'changedIndexes' => $changedIndexes,
    ));
    return array_merge($simplified, array('applied' => true, 'dryRun' => false), $write);
}

function leo_section_rollback()
{
    $backupPath = leo_ui_kit_arg('backup');
    if (!$backupPath || !is_file($backupPath)) {
        leo_ui_kit_error('section rollback requires --backup=<backup.json>.');
    }
    $backup = json_decode(file_get_contents($backupPath), true);
    if (!is_array($backup) || !isset($backup['idPost'], $backup['idLang'], $backup['content'])) {
        leo_ui_kit_error('Backup file is not a valid leo-ui-kit section backup.');
    }
    $apply = leo_ui_kit_bool_arg('apply', false);
    $idPost = (int) $backup['idPost'];
    $idLang = (int) $backup['idLang'];
    $defaultLang = leo_ui_kit_default_lang();
    $idShop = (int) Context::getContext()->shop->id;
    if ($idLang !== $defaultLang) {
        leo_ui_kit_error("Refusing rollback of language {$idLang}: only the default language ({$defaultLang}) may be written.");
    }
    if (isset($backup['idShop']) && (int) $backup['idShop'] !== $idShop) {
        leo_ui_kit_error("Backup belongs to shop {$backup['idShop']}, current context is shop {$idShop}.");
    }
    $tree = leo_section_json_decode($backup['content']);
    $db = Db::getInstance();
    $current = $db->getRow(
        'SELECT cl.content FROM `' . _DB_PREFIX_ . 'leoelements_contents_lang` cl WHERE cl.id_leoelements_contents = ' . (int) $idPost . ' AND cl.id_lang = ' . (int) $idLang
    );
    if (!$current) {
        leo_ui_kit_error("Content {$idPost} language {$idLang} no longer exists.");
    }
    $simplified = array(
        'dryRun' => !$apply,
        'mode' => 'rollback',
        'idPost' => $idPost,
        'idLang' => $idLang,
        'idShop' => $idShop,
        'backupPath' => $backupPath,
        'backupHash' => leo_ui_kit_sha($backup['content']),
        'currentHash' => leo_ui_kit_sha($current['content']),
        'beforeCount' => count(leo_section_json_decode($current['content'])),
        'afterCount' => count($tree),
    );
    if (!$apply) {
        $simplified['message'] = 'Dry run only. Re-run with --apply to restore this backup.';
        return $simplified;
    }
    $backupDir = leo_ui_kit_arg('backup-dir', null);
    $write = leo_section_write($idPost, $idLang, $idShop, $tree, $backupDir, array('rollbackFrom' => $backupPath));
    return array_merge($simplified, array('applied' => true, 'dryRun' => false, 'rolledBack' => true), $write);
}

leo_ui_kit_run(function () {
    $action = leo_ui_kit_arg('action', 'apply');
    if ($action === 'rollback') {
        return leo_section_rollback();
    }
    if ($action === 'apply') {
        return leo_section_apply();
    }
    leo_ui_kit_error("Unknown section action \"{$action}\". Use apply or rollback.");
});

<?php
require_once __DIR__ . '/bootstrap.php';

function leo_widget_sanitize($value, $depth = 0)
{
    if ($depth > 12) {
        return null;
    }
    if (is_scalar($value) || $value === null) {
        return $value;
    }
    if (is_object($value)) {
        if ($value instanceof JsonSerializable) {
            return leo_widget_sanitize($value->jsonSerialize(), $depth + 1);
        }
        if (method_exists($value, 'get_config')) {
            return leo_widget_sanitize($value->get_config(), $depth + 1);
        }
        return null;
    }
    if (is_array($value)) {
        $out = array();
        foreach ($value as $key => $item) {
            if ($item instanceof Closure) {
                $out[$key] = '[callable]';
                continue;
            }
            $out[$key] = leo_widget_sanitize($item, $depth + 1);
        }
        return $out;
    }
    return null;
}

function leo_widget_option_keys($options)
{
    if (!is_array($options)) {
        return array();
    }
    $keys = array();
    $isList = array_keys($options) === range(0, count($options) - 1);
    foreach ($options as $key => $option) {
        if ($isList && is_array($option) && isset($option['value'])) {
            $keys[] = (string) $option['value'];
        } else {
            $keys[] = (string) $key;
        }
    }
    return array_values(array_unique($keys));
}

function leo_widget_control_summary($name, $control)
{
    if (!is_array($control)) {
        return array('name' => $name, 'type' => null, 'raw' => $control);
    }
    $type = isset($control['type']) ? $control['type'] : null;
    $summary = array(
        'name' => isset($control['name']) ? $control['name'] : $name,
        'type' => $type,
        'tab' => isset($control['tab']) ? $control['tab'] : null,
        'section' => isset($control['section']) ? $control['section'] : null,
        'label' => isset($control['label']) ? $control['label'] : null,
        'default' => array_key_exists('default', $control) ? leo_widget_sanitize($control['default']) : null,
    );
    if (array_key_exists('options', $control)) {
        $summary['options'] = leo_widget_option_keys($control['options']);
    }
    if (!empty($control['responsive'])) {
        $summary['responsive'] = leo_widget_sanitize($control['responsive']);
    }
    if (!empty($control['condition'])) {
        $summary['condition'] = leo_widget_sanitize($control['condition']);
    }
    if (!empty($control['prefix_class'])) {
        $summary['prefixClass'] = leo_widget_sanitize($control['prefix_class']);
    }
    if (!empty($control['fields']) && is_array($control['fields'])) {
        $fields = array();
        foreach ($control['fields'] as $fieldName => $field) {
            $fields[$fieldName] = leo_widget_control_summary($fieldName, $field);
        }
        $summary['fields'] = $fields;
    }
    if (isset($control['multiple']) && is_scalar($control['multiple'])) {
        $summary['multiple'] = $control['multiple'];
    }
    if (isset($control['separator']) && is_scalar($control['separator'])) {
        $summary['separator'] = $control['separator'];
    }
    return $summary;
}

function leo_widget_controls_for($object)
{
    $controls = array();
    if (method_exists($object, 'get_stack')) {
        $stack = $object->get_stack(true);
        if (is_array($stack) && isset($stack['controls']) && is_array($stack['controls'])) {
            $controls = $stack['controls'];
        }
    } elseif (method_exists($object, 'get_config')) {
        $cfg = $object->get_config();
        if (is_array($cfg) && isset($cfg['controls'])) {
            $controls = $cfg['controls'];
        }
    }
    $out = array();
    foreach ($controls as $key => $control) {
        $out[$key] = leo_widget_control_summary($key, $control);
    }
    return $out;
}

leo_ui_kit_run(function () {
    $requested = leo_ui_kit_arg('types', '');
    $types = array();
    if (is_array($requested)) {
        $types = $requested;
    } elseif (is_string($requested) && $requested !== '') {
        $types = array_filter(array_map('trim', explode(',', $requested)));
    }
    $all = leo_ui_kit_bool_arg('all', false);

    $module = Module::getInstanceByName('leoelements');
    if (!$module) {
        leo_ui_kit_error('leoelements module is not installed or cannot be loaded.');
    }
    $plugin = LeoElements\Plugin::instance();
    $widgets = $plugin->widgets_manager->get_widget_types();
    $configs = $plugin->widgets_manager->get_widget_types_config();

    $registry = array();
    foreach ($widgets as $name => $widget) {
        $config = isset($configs[$name]) && is_array($configs[$name]) ? $configs[$name] : array();
        $registry[$name] = array(
            'name' => $name,
            'title' => isset($config['title']) ? $config['title'] : null,
            'editable' => array_key_exists('editable', $config) ? (bool) $config['editable'] : true,
            'showInPanel' => isset($config['show_in_panel']) ? (bool) $config['show_in_panel'] : null,
        );
    }
    ksort($registry);

    if ($all && empty($types)) {
        $types = array_merge(array('section', 'column'), array_keys($registry));
    }

    $schemas = array();
    foreach ($types as $type) {
        $lookup = strtolower($type);
        if ($lookup === 'section') {
            $object = new LeoElements\Element_Section();
            $controls = leo_widget_controls_for($object);
            $schemas[$type] = array(
                'requested' => $type,
                'canonical' => 'section',
                'kind' => 'element',
                'registered' => true,
                'editable' => null,
                'title' => 'Section',
                'class' => get_class($object),
                'controls' => $controls,
                'controlKeys' => array_keys($controls),
            );
            continue;
        }
        if ($lookup === 'column') {
            $object = new LeoElements\Element_Column();
            $controls = leo_widget_controls_for($object);
            $schemas[$type] = array(
                'requested' => $type,
                'canonical' => 'column',
                'kind' => 'element',
                'registered' => true,
                'editable' => null,
                'title' => 'Column',
                'class' => get_class($object),
                'controls' => $controls,
                'controlKeys' => array_keys($controls),
            );
            continue;
        }
        if (!isset($widgets[$type])) {
            $schemas[$type] = array(
                'requested' => $type,
                'canonical' => $type,
                'kind' => 'widget',
                'registered' => false,
                'editable' => null,
                'title' => null,
                'error' => 'Widget is not registered by Widgets_Manager::get_widget_types().',
                'controls' => array(),
                'controlKeys' => array(),
            );
            continue;
        }
        $widget = $widgets[$type];
        $config = isset($configs[$type]) && is_array($configs[$type]) ? $configs[$type] : array();
        $controls = leo_widget_controls_for($widget);
        $schemas[$type] = array(
            'requested' => $type,
            'canonical' => $type,
            'kind' => 'widget',
            'registered' => true,
            'editable' => array_key_exists('editable', $config) ? (bool) $config['editable'] : true,
            'title' => isset($config['title']) ? $config['title'] : null,
            'class' => get_class($widget),
            'sourceFile' => isset($config['widget_type']) ? $config['widget_type'] : null,
            'controls' => $controls,
            'controlKeys' => array_keys($controls),
        );
    }

    return array(
        'generatedAt' => gmdate('c'),
        'registry' => array_values($registry),
        'schema' => $schemas,
        'notes' => array(
            'Controls come from the live Leo Elements registry via get_stack()/get_config().',
            'Keys with _tablet/_mobile suffixes are expanded responsive variants where the module exposes them.',
            'Values in "options" are allowed option keys, not display labels.',
        ),
    );
});

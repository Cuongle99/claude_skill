# sign-in (blueprint conventions)

- `sign-in` needs an explicit `_id` on all 8 default dropdown items (`visitor_dropdown` 2 + `customer_dropdown` 6) to avoid `Undefined array key "_id"` warnings in `modules/leoelements/core/files/css/base.php:764`.

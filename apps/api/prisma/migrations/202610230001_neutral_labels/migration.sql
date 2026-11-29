UPDATE "Division"
SET name = 'Подразделение 1'
WHERE code = 'D1' AND name = 'Условное учебное подразделение';

UPDATE "User" AS account
SET name = labels.current_name
FROM (VALUES
  ('admin@demo.local', 'Учебный администратор', 'Администратор'),
  ('economist@demo.local', 'Учебный экономист', 'Экономист'),
  ('approver@demo.local', 'Учебный руководитель', 'Руководитель')
) AS labels(email, previous_name, current_name)
WHERE account.email = labels.email AND account.name = labels.previous_name;

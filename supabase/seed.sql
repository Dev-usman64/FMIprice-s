-- PayLedger HR — Sample Seed Script (PKT / Pakistan Office)
INSERT INTO public.holidays (title, holiday_date, type, is_paid, scope, notes)
VALUES
  ('Allama Iqbal Day', '2026-11-09', 'paid_holiday', true, 'all', 'Federal public holiday'),
  ('Quaid-e-Azam Day', '2026-12-25', 'paid_holiday', true, 'all', 'National public holiday'),
  ('Year-End Maintenance Off', '2026-12-31', 'company_off', true, 'all', 'Office closed for annual audit');

-- Snow Goose App 2.1.1: Rhiannon's address is rms@snowgooseinn.com (her sign-in account), not rs@.
-- staff_roles is matched to the signed-in user by email, so the old address also kept her
-- manager permissions (close MAFs, schedules, checklists) from applying.
update public.staff_roles set email = 'rms@snowgooseinn.com' where lower(email) = 'rs@snowgooseinn.com';
update public.maintenance_assignees set email = 'rms@snowgooseinn.com' where lower(email) = 'rs@snowgooseinn.com';

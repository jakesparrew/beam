create or replace view v_webinar_conversions as
select f.registration_id, f.webinar_id, f.person_id, f.person_status, f.anchor_at,
       (select min(b.created_at) from bookings b join sessions s on s.id = b.session_id
         where b.person_id = f.person_id and b.status in ('confirmed', 'attended') and b.created_at > f.anchor_at
           and s.event_category is distinct from 'webinar') as first_booking_at,
       fo.paid_at as first_paid_order_at,
       fo.total_cents as first_paid_order_cents,
       coalesce((select sum(o.total_cents) from orders o
         where o.person_id = f.person_id and o.status = 'paid' and o.paid_at > f.anchor_at
           and o.paid_at <= f.anchor_at + interval '365 days'), 0)::int as revenue_365d_cents
from v_webinar_registration_facts f
left join lateral (select o.paid_at, o.total_cents from orders o
                   where o.person_id = f.person_id and o.status = 'paid' and o.paid_at > f.anchor_at
                   order by o.paid_at, o.id limit 1) fo on true;
--> statement-breakpoint
-- The event reminders leave webinars out (a new version: published versions never change) ...
with next as (
  insert into automation_versions (automation_id, version, definition, definition_hash, change_note)
  select a.id, v.version + 1, jsonb_set(v.definition, '{trigger,where,data.event_category}', '{"ne": "webinar"}'), 'migration-0074', 'Webinars have their own reminders'
  from automations a join automation_versions v on v.id = a.current_version_id
  where a.slug = 'event-registration' and v.definition #> '{trigger,where}' is not null and v.definition #> '{trigger,where,data.event_category}' is null
    and v.version = (select max(x.version) from automation_versions x where x.automation_id = a.id)
  returning id, automation_id
)
update automations a set current_version_id = next.id, updated_at = now() from next where a.id = next.automation_id;
--> statement-breakpoint
-- ... and the webinar reminders, with the link to watch, go on.
with next as (
  insert into automation_versions (automation_id, version, definition, definition_hash, change_note)
  select a.id, v.version + 1, jsonb_set(v.definition, '{trigger,where,data.source}', '{"ne": "provider"}'), 'migration-0074', 'Registrations made on WebinarGeek get its own reminders'
  from automations a join automation_versions v on v.id = a.current_version_id
  where a.slug = 'webinar-registration' and a.status = 'draft' and v.definition #> '{trigger,where}' is not null
    and v.version = (select max(x.version) from automation_versions x where x.automation_id = a.id)
  returning id, automation_id
)
update automations a set current_version_id = next.id, status = 'active', activated_at = now(), updated_at = now() from next where a.id = next.automation_id;

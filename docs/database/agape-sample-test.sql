-- Sample: Agape Christian Fellowship, as in the notes. Run after all migrations. Rolls back at the end.
BEGIN;
INSERT INTO traditions (code,name_en,name_sw) VALUES ('pentecostal','Pentecostal','Kipentekoste');
INSERT INTO users (id,name,email,phone_number) VALUES
 ('00000000-0000-0000-0000-0000000000a1','Datius Bijengwa','255700000001@phone.fukweni.local','+255700000001'),
 ('00000000-0000-0000-0000-0000000000a2','IT Taifa','255700000002@phone.fukweni.local','+255700000002'),
 ('00000000-0000-0000-0000-0000000000a3','IT Mkoa Dar','255700000003@phone.fukweni.local','+255700000003'),
 ('00000000-0000-0000-0000-0000000000a4','Mhazini Kunduchi','255700000004@phone.fukweni.local','+255700000004');

-- Organization and its levels
INSERT INTO units (id,kind,name,tradition_id) SELECT '00000000-0000-0000-0000-00000000aa01','organization','Agape Christian Fellowship',id FROM traditions;
INSERT INTO level_definitions (organization_id,depth,name_en,name_sw,unit_kind) VALUES
 ('00000000-0000-0000-0000-00000000aa01',1,'Region','Mkoa','level'),
 ('00000000-0000-0000-0000-00000000aa01',2,'District','Wilaya','level'),
 ('00000000-0000-0000-0000-00000000aa01',3,'Sector','Kata','level'),
 ('00000000-0000-0000-0000-00000000aa01',4,'Church','Kanisa','church');
INSERT INTO units (id,kind,parent_id,name) VALUES
 ('00000000-0000-0000-0000-00000000aa02','level','00000000-0000-0000-0000-00000000aa01','Mkoa wa Dar es Salaam'),
 ('00000000-0000-0000-0000-00000000aa03','level','00000000-0000-0000-0000-00000000aa02','Wilaya ya Kinondoni'),
 ('00000000-0000-0000-0000-00000000aa04','level','00000000-0000-0000-0000-00000000aa03','Kata ya Kunduchi'),
 ('00000000-0000-0000-0000-00000000aa05','church','00000000-0000-0000-0000-00000000aa04','Agape Kunduchi'),
 ('00000000-0000-0000-0000-00000000aa06','group','00000000-0000-0000-0000-00000000aa05','Kwaya ya Vijana'),
 ('00000000-0000-0000-0000-00000000aa07','level','00000000-0000-0000-0000-00000000aa01','Mkoa wa Mwanza');

-- Offices: Askofu (owner) at the top, IT at the top, IT at Mkoa Dar, Mhazini at the church
INSERT INTO offices (id,unit_id,role_id,title_id,is_head) VALUES
 ('00000000-0000-0000-0000-00000000bb01','00000000-0000-0000-0000-00000000aa01',(SELECT id FROM roles WHERE key='owner' AND organization_id IS NULL),(SELECT id FROM titles WHERE name_sw='Askofu'),true),
 ('00000000-0000-0000-0000-00000000bb02','00000000-0000-0000-0000-00000000aa01',(SELECT id FROM roles WHERE key='it' AND organization_id IS NULL),(SELECT id FROM titles WHERE name_sw='Afisa TEHAMA'),false),
 ('00000000-0000-0000-0000-00000000bb03','00000000-0000-0000-0000-00000000aa02',(SELECT id FROM roles WHERE key='it' AND organization_id IS NULL),(SELECT id FROM titles WHERE name_sw='Afisa TEHAMA'),false),
 ('00000000-0000-0000-0000-00000000bb04','00000000-0000-0000-0000-00000000aa05',(SELECT id FROM roles WHERE key='treasurer' AND organization_id IS NULL),(SELECT id FROM titles WHERE name_sw='Mhazini'),false);
INSERT INTO office_holders (office_id,user_id,granted_by) VALUES
 ('00000000-0000-0000-0000-00000000bb01','00000000-0000-0000-0000-0000000000a1',NULL),
 ('00000000-0000-0000-0000-00000000bb02','00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-0000000000a1'),
 ('00000000-0000-0000-0000-00000000bb03','00000000-0000-0000-0000-0000000000a3','00000000-0000-0000-0000-0000000000a2'),
 ('00000000-0000-0000-0000-00000000bb04','00000000-0000-0000-0000-0000000000a4','00000000-0000-0000-0000-0000000000a3');

\echo '--- tree'
SELECT depth, kind, name FROM units WHERE root_id='00000000-0000-0000-0000-00000000aa01' ORDER BY path;

\echo '--- checks (expected t,t,f,t,f,f)'
SELECT has_permission('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa05','money.payout') AS askofu_payout_kunduchi,
       has_permission('00000000-0000-0000-0000-0000000000a3','00000000-0000-0000-0000-00000000aa04','tree.create_child') AS it_dar_create_under_kata,
       has_permission('00000000-0000-0000-0000-0000000000a3','00000000-0000-0000-0000-00000000aa07','tree.create_child') AS it_dar_in_mwanza,
       has_permission('00000000-0000-0000-0000-0000000000a4','00000000-0000-0000-0000-00000000aa05','money.record') AS mhazini_record,
       has_permission('00000000-0000-0000-0000-0000000000a4','00000000-0000-0000-0000-00000000aa05','offices.manage') AS mhazini_hire,
       has_permission('00000000-0000-0000-0000-0000000000a4','00000000-0000-0000-0000-00000000aa04','money.record') AS mhazini_up_tree;

-- Offering types named by the organization, used by the church
INSERT INTO offering_types (id,unit_id,code,name_en,name_sw,category) VALUES
 ('00000000-0000-0000-0000-00000000cc01','00000000-0000-0000-0000-00000000aa01','zaka','Tithe','Zaka','tithe'),
 ('00000000-0000-0000-0000-00000000cc02','00000000-0000-0000-0000-00000000aa05','ujenzi','Building','Ujenzi','project');
INSERT INTO contributions (id,unit_id,offering_type_id,user_id,amount,method,recorded_by,receipt_no) VALUES
 ('00000000-0000-0000-0000-00000000dd01','00000000-0000-0000-0000-00000000aa05','00000000-0000-0000-0000-00000000cc01','00000000-0000-0000-0000-0000000000a1',50000,'cash','00000000-0000-0000-0000-0000000000a4','R-0001');
\echo '--- offering types usable at Agape Kunduchi'
SELECT ot.name_sw FROM offering_types ot JOIN units owner ON owner.id=ot.unit_id JOIN units c ON c.id='00000000-0000-0000-0000-00000000aa05'
 WHERE ot.is_active AND (ot.unit_id=c.id OR (ot.inherit_down AND c.path <@ owner.path)) ORDER BY 1;

\echo '--- money row cannot change (expect error caught)'
SAVEPOINT s1;
DO $$ BEGIN
  UPDATE contributions SET amount = 1 WHERE id='00000000-0000-0000-0000-00000000dd01';
  RAISE NOTICE 'NOT BLOCKED';
EXCEPTION WHEN others THEN RAISE NOTICE 'blocked: %', SQLERRM; END $$;
ROLLBACK TO s1;
INSERT INTO contributions (unit_id,offering_type_id,amount,method,recorded_by,reverses_id) VALUES
 ('00000000-0000-0000-0000-00000000aa05','00000000-0000-0000-0000-00000000cc01',-50000,'cash','00000000-0000-0000-0000-0000000000a4','00000000-0000-0000-0000-00000000dd01');

\echo '--- move Wilaya ya Kinondoni (with its Kata, church and choir) to Mkoa wa Mwanza, then check the church path moved too'
UPDATE units SET parent_id='00000000-0000-0000-0000-00000000aa07' WHERE id='00000000-0000-0000-0000-00000000aa03';
SELECT name, depth, path <@ (SELECT path FROM units WHERE id='00000000-0000-0000-0000-00000000aa07') AS under_mwanza
  FROM units WHERE id IN ('00000000-0000-0000-0000-00000000aa05','00000000-0000-0000-0000-00000000aa06');
SELECT has_permission('00000000-0000-0000-0000-0000000000a3','00000000-0000-0000-0000-00000000aa05','tree.create_child') AS it_dar_after_move_expect_f;

\echo '--- post as the church, member feed'
INSERT INTO posts (author_user_id,as_unit_id,kind,body,status,published_at) VALUES
 ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000aa06','dance','Kwaya ikicheza','published',now());
SELECT p.kind, u.name AS posted_as, a.name AS real_person FROM posts p JOIN units u ON u.id=p.as_unit_id JOIN users a ON a.id=p.author_user_id;
ROLLBACK;

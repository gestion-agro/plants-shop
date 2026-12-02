-- ============ SCHEMA PLANTS SHOP (Supabase / PostgreSQL) ============
create extension if not exists pgcrypto;

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  prenom text, nom text,
  role text not null check (role in ('prof','eleve')),
  actif boolean not null default true,
  created_at timestamptz not null default now()
);

create table produits (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  categorie text not null,            -- maraîcher / fleurs comestibles / ornementales / aromatiques
  variete text,
  description text,
  image_url text,
  prix numeric(8,2) not null check (prix >= 0),
  stock integer not null default 0 check (stock >= 0),   -- stock DISPONIBLE (réservations déjà déduites)
  actif boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table canaux (id uuid primary key default gen_random_uuid(), nom text not null unique);

create table creneaux (
  id uuid primary key default gen_random_uuid(),
  canal_id uuid not null references canaux on delete cascade,
  date date not null,
  capacite integer,                    -- null = illimité (nb de commandes)
  actif boolean not null default true,
  unique (canal_id, date)
);

create table clients (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  prenom text not null, nom text not null,
  tel text, age integer check (age between 5 and 120), csp text,
  consentement boolean not null default false,
  created_at timestamptz not null default now()
);

create table commandes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients,
  creneau_id uuid not null references creneaux,
  statut text not null default 'en_attente' check (statut in ('en_attente','validee','retiree','annulee')),
  total numeric(10,2) not null default 0,
  validee_par uuid references profiles, validee_at timestamptz,
  created_at timestamptz not null default now()
);

create table commande_lignes (
  id uuid primary key default gen_random_uuid(),
  commande_id uuid not null references commandes on delete cascade,
  produit_id uuid not null references produits,
  quantite integer not null check (quantite > 0),
  prix_unitaire numeric(8,2) not null
);

create table mouvements_stock (
  id uuid primary key default gen_random_uuid(),
  produit_id uuid not null references produits,
  delta integer not null,
  motif text not null,                 -- production, perte, reservation, annulation, correction...
  commande_id uuid references commandes,
  created_by uuid default auth.uid() references profiles,
  created_at timestamptz not null default now()
);

-- ---------- helpers de droits ----------
create or replace function is_staff() returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from profiles where id = auth.uid() and actif) $$;
create or replace function is_prof() returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from profiles where id = auth.uid() and actif and role='prof') $$;

-- le stock ne peut changer que via les fonctions ci-dessous (traçabilité)
create or replace function protege_stock() returns trigger language plpgsql as $$
begin
  if new.stock <> old.stock and coalesce(current_setting('app.rpc', true),'') <> 'on' then
    raise exception 'Modifier le stock via "ajuster_stock" uniquement';
  end if;
  return new;
end $$;
create trigger t_protege_stock before update on produits for each row execute function protege_stock();

-- ---------- commande publique (réservation = bloque le stock) ----------
create or replace function passer_commande(p_client jsonb, p_creneau uuid, p_lignes jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_client uuid; v_cmd uuid; v_total numeric := 0; l jsonb; v_prix numeric; v_q int; v_pid uuid; v_cap int; v_n int; v_email text;
begin
  perform set_config('app.rpc','on',true);
  if coalesce((p_client->>'consentement')::boolean,false) is not true then raise exception 'Consentement obligatoire'; end if;
  v_email := lower(trim(p_client->>'email'));
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'E-mail invalide'; end if;
  if coalesce(trim(p_client->>'nom'),'')='' or coalesce(trim(p_client->>'prenom'),'')='' then raise exception 'Nom et prénom obligatoires'; end if;
  if jsonb_typeof(p_lignes)<>'array' or jsonb_array_length(p_lignes) not between 1 and 40 then raise exception 'Panier invalide'; end if;

  select capacite into v_cap from creneaux where id=p_creneau and actif and date >= current_date;
  if not found then raise exception 'Créneau indisponible'; end if;
  select count(*) into v_n from commandes where creneau_id=p_creneau and statut<>'annulee';
  if v_cap is not null and v_n >= v_cap then raise exception 'Créneau complet'; end if;

  insert into clients(email,prenom,nom,tel,age,csp,consentement)
  values (v_email, trim(p_client->>'prenom'), trim(p_client->>'nom'), nullif(trim(p_client->>'tel'),''),
          nullif(p_client->>'age','')::int, nullif(trim(p_client->>'csp'),''), true)
  on conflict (email) do update set prenom=excluded.prenom, nom=excluded.nom, tel=excluded.tel,
     age=coalesce(excluded.age,clients.age), csp=coalesce(excluded.csp,clients.csp), consentement=true
  returning id into v_client;

  insert into commandes(client_id,creneau_id) values (v_client,p_creneau) returning id into v_cmd;

  for l in select * from jsonb_array_elements(p_lignes) loop
    v_pid := (l->>'produit_id')::uuid; v_q := (l->>'quantite')::int;
    if v_q is null or v_q < 1 or v_q > 200 then raise exception 'Quantité invalide'; end if;
    update produits set stock = stock - v_q where id=v_pid and actif and stock >= v_q returning prix into v_prix;
    if not found then raise exception 'Stock insuffisant pour un produit du panier'; end if;
    insert into commande_lignes(commande_id,produit_id,quantite,prix_unitaire) values (v_cmd,v_pid,v_q,v_prix);
    insert into mouvements_stock(produit_id,delta,motif,commande_id,created_by) values (v_pid,-v_q,'reservation',v_cmd,null);
    v_total := v_total + v_q*v_prix;
  end loop;
  update commandes set total=v_total where id=v_cmd;
  return v_cmd;
end $$;
grant execute on function passer_commande(jsonb,uuid,jsonb) to anon, authenticated;

-- ---------- changement de statut (élèves + profs) ----------
create or replace function changer_statut(p_commande uuid, p_statut text) returns void
language plpgsql security definer set search_path=public as $$
declare v_old text; r record;
begin
  if not is_staff() then raise exception 'Accès refusé'; end if;
  if p_statut not in ('en_attente','validee','retiree','annulee') then raise exception 'Statut inconnu'; end if;
  perform set_config('app.rpc','on',true);
  select statut into v_old from commandes where id=p_commande for update;
  if v_old is null then raise exception 'Commande introuvable'; end if;
  if v_old='annulee' then raise exception 'Commande déjà annulée'; end if;
  if p_statut='annulee' then
    for r in select produit_id, quantite from commande_lignes where commande_id=p_commande loop
      update produits set stock = stock + r.quantite where id=r.produit_id;
      insert into mouvements_stock(produit_id,delta,motif,commande_id) values (r.produit_id,r.quantite,'annulation',p_commande);
    end loop;
  end if;
  update commandes set statut=p_statut,
     validee_par = case when p_statut='validee' then auth.uid() else validee_par end,
     validee_at  = case when p_statut='validee' then now() else validee_at end
   where id=p_commande;
end $$;

-- ---------- ajustement manuel du stock (production, perte...) ----------
create or replace function ajuster_stock(p_produit uuid, p_delta int, p_motif text) returns void
language plpgsql security definer set search_path=public as $$
begin
  if not is_staff() then raise exception 'Accès refusé'; end if;
  perform set_config('app.rpc','on',true);
  update produits set stock = stock + p_delta where id=p_produit;   -- check(stock>=0) protège
  insert into mouvements_stock(produit_id,delta,motif) values (p_produit,p_delta,coalesce(nullif(p_motif,''),'correction'));
end $$;

-- ---------- fin d'année : désactiver tous les élèves ----------
create or replace function archiver_eleves() returns int language plpgsql security definer set search_path=public as $$
declare n int;
begin
  if not is_prof() then raise exception 'Réservé aux professeurs'; end if;
  update profiles set actif=false where role='eleve'; get diagnostics n = row_count; return n;
end $$;

-- ---------- suivi par élève ----------
create view vue_suivi_eleves with (security_invoker=true) as
select p.id, p.prenom, p.nom, p.actif,
  (select count(*) from commandes c where c.validee_par=p.id) as commandes_validees,
  (select coalesce(sum(c.total),0) from commandes c where c.validee_par=p.id) as ca_valide,
  (select count(*) from mouvements_stock m where m.created_by=p.id) as mouvements_stock
from profiles p;

-- ---------- RLS ----------
alter table profiles enable row level security;
alter table produits enable row level security;
alter table canaux enable row level security;
alter table creneaux enable row level security;
alter table clients enable row level security;
alter table commandes enable row level security;
alter table commande_lignes enable row level security;
alter table mouvements_stock enable row level security;

create policy p_sel on profiles for select using (id=auth.uid() or is_staff());
create policy p_upd on profiles for update using (is_prof()) with check (is_prof());
create policy p_del on profiles for delete using (is_prof());

create policy pr_sel on produits for select using (actif or is_staff());
create policy pr_ins on produits for insert with check (is_staff());
create policy pr_upd on produits for update using (is_staff()) with check (is_staff());
create policy pr_del on produits for delete using (is_prof());

create policy ca_sel on canaux for select using (true);
create policy ca_all on canaux for all using (is_prof()) with check (is_prof());

create policy cr_sel on creneaux for select using ((actif and date >= current_date) or is_staff());
create policy cr_ins on creneaux for insert with check (is_staff());
create policy cr_upd on creneaux for update using (is_staff()) with check (is_staff());
create policy cr_del on creneaux for delete using (is_prof());

-- fiches clients : profs ET élèves (lecture + modification), suppression prof (RGPD)
create policy cl_sel on clients for select using (is_staff());
create policy cl_upd on clients for update using (is_staff()) with check (is_staff());
create policy cl_del on clients for delete using (is_prof());

create policy co_sel on commandes for select using (is_staff());
create policy li_sel on commande_lignes for select using (is_staff());
create policy mv_sel on mouvements_stock for select using (is_staff());

insert into canaux(nom) values ('Marché'),('Super U'),('CSE'),('Magasin du lycée'),('Vente interne');

begin;
create schema pc;
set local search_path=pc,public;
create table profiles(id uuid primary key references auth.users, nome text, role text not null default 'entrada' check(role in('admin','entrada','cobrador','loja')), ativo boolean not null default false, pode_desconto boolean not null default false, pode_estorno boolean not null default false);
create table parking_settings(id uuid primary key default gen_random_uuid(), capacidade int not null check(capacidade>0), alerta_pct int not null default 85, compra_minima numeric not null default 0);
insert into parking_settings(capacidade) values(50);
create table vehicles(id uuid primary key default gen_random_uuid(), placa text unique not null, tipo text not null, marca text, modelo text, cor text);
create table pricing_rules(id uuid primary key default gen_random_uuid(), nome text not null, tipo text not null, valor_inicial numeric not null default 0, minutos_incluidos int not null default 60, valor_hora numeric not null default 0, tolerancia int not null default 0, diaria numeric, maximo numeric, hora_de time not null default '00:00', hora_ate time not null default '23:59:59', dias int[] not null default '{0,1,2,3,4,5,6}', prioridade int not null default 0, ativo boolean not null default true);
insert into pricing_rules(nome,tipo,valor_inicial,valor_hora,tolerancia,diaria) values('Carro','carro',10,5,10,40),('Moto','moto',5,2,10,20),('Caminhonete','caminhonete',15,7,10,60),('Outros','outro',15,7,10,60);
create sequence ticket_seq;
create table parking_sessions(id uuid primary key default gen_random_uuid(), codigo bigint unique not null default nextval('ticket_seq'), vehicle_id uuid not null references vehicles, placa text not null, tipo text not null, modelo text, cor text, obs text, tarifa jsonb not null, entrada timestamptz not null default now(), saida timestamptz, status text not null default 'aberta' check(status in('aberta','finalizada')), isencao text check(isencao in('loja','cortesia','desconto')), motivo text, cupom text unique, valor_compra numeric, entrada_por uuid references profiles, saida_por uuid references profiles);
create unique index uma_sessao_aberta on parking_sessions(placa) where status='aberta';
create index on parking_sessions(status,entrada);
create table payments(id uuid primary key default gen_random_uuid(), session_id uuid not null references parking_sessions, valor numeric not null check(valor>=0), forma text not null check(forma in('dinheiro','pix','debito','credito','cortesia','outros')), por uuid not null references profiles, criado_em timestamptz not null default now(), estornado_em timestamptz, estornado_por uuid, motivo_estorno text);
create table notifications(id uuid primary key default gen_random_uuid(), texto text not null, criado_em timestamptz not null default now());
create table audit_logs(id uuid primary key default gen_random_uuid(), user_id uuid, acao text not null, dados jsonb, criado_em timestamptz not null default now());

create function novo_usuario() returns trigger language plpgsql security definer set search_path=pc,public as $$begin insert into profiles(id,nome) values(new.id,new.email); return new; end$$;
create trigger pc_novo_usuario after insert on auth.users for each row execute function novo_usuario();
create function meu_papel() returns text language sql stable security definer set search_path=pc,public as $$select role from profiles where id=auth.uid() and ativo$$;
create function exigir(variadic r text[]) returns void language plpgsql as $$begin if coalesce(pc.meu_papel()<>all(r),true) then raise exception 'Sem permissão'; end if; end$$;
create function log(a text,d jsonb) returns void language sql security definer set search_path=pc,public as $$insert into audit_logs(user_id,acao,dados) values(auth.uid(),a,d)$$;
revoke execute on function log(text,jsonb) from public,anon,authenticated;

create function devido(s parking_sessions) returns numeric language plpgsql stable security definer set search_path=pc,public as $$
declare t jsonb:=s.tarifa; m int:=ceil(extract(epoch from coalesce(s.saida,now())-s.entrada)/60); d int; r int; v numeric; p numeric;
begin
 if s.isencao is not null or m<=(t->>'tolerancia')::int then return 0; end if;
 d:=case when t->>'diaria' is null then 0 else m/1440 end; r:=m-d*1440;
 v:=case when r=0 then 0 else (t->>'valor_inicial')::numeric+greatest(0,ceil((r-(t->>'minutos_incluidos')::int)/60.0))*(t->>'valor_hora')::numeric end;
 if t->>'diaria' is not null then v:=d*(t->>'diaria')::numeric+least(v,(t->>'diaria')::numeric); end if;
 v:=least(v,coalesce((t->>'maximo')::numeric,v));
 select coalesce(sum(valor),0) into p from payments where session_id=s.id and estornado_em is null;
 return greatest(v-p,0);
end$$;
revoke execute on function devido(parking_sessions) from public,anon,authenticated;

create function registrar_entrada(p_placa text,p_tipo text,p_modelo text,p_cor text,p_obs text) returns bigint language plpgsql security definer set search_path=pc,public as $$
declare c int; v uuid; t jsonb; cod bigint; pl text:=upper(regexp_replace(p_placa,'[^A-Za-z0-9]','','g')); agora timestamp:=now() at time zone 'America/Sao_Paulo';
begin
 perform exigir('admin','entrada');
 if length(pl)<>7 then raise exception 'Placa inválida'; end if;
 select capacidade into c from parking_settings for update;
 if (select count(*) from parking_sessions where status='aberta')>=c then raise exception 'Estacionamento lotado'; end if;
 if exists(select 1 from parking_sessions where placa=pl and status='aberta') then raise exception 'Este veículo já está no pátio'; end if;
 select to_jsonb(x) into t from pricing_rules x where ativo and tipo=p_tipo and extract(dow from agora)::int=any(dias) and agora::time between hora_de and hora_ate order by prioridade desc limit 1;
 if t is null then raise exception 'Sem tarifa ativa para este tipo e horário'; end if;
 insert into vehicles(placa,tipo,modelo,cor) values(pl,p_tipo,p_modelo,p_cor) on conflict(placa) do update set tipo=excluded.tipo,modelo=excluded.modelo,cor=excluded.cor returning id into v;
 insert into parking_sessions(vehicle_id,placa,tipo,modelo,cor,obs,tarifa,entrada_por) values(v,pl,p_tipo,p_modelo,p_cor,p_obs,t,auth.uid()) returning codigo into cod;
 insert into notifications(texto) values('Nova entrada: '||pl);
 perform log('entrada',jsonb_build_object('placa',pl));
 return cod;
end$$;

create function patio() returns table(id uuid,codigo bigint,placa text,modelo text,cor text,entrada timestamptz,isencao text,devido numeric) language plpgsql security definer set search_path=pc,public as $$
#variable_conflict use_column
begin
 perform exigir('admin','entrada','cobrador','loja');
 return query select s.id,s.codigo,s.placa,s.modelo,s.cor,s.entrada,s.isencao,case when meu_papel() in('admin','cobrador') then devido(s) end from parking_sessions s where s.status='aberta' order by s.entrada desc;
end$$;

create function isentar_loja(p_id uuid,p_cupom text,p_valor numeric) returns void language plpgsql security definer set search_path=pc,public as $$
begin
 perform exigir('admin','loja');
 if coalesce(trim(p_cupom),'')='' then raise exception 'Informe o número do cupom'; end if;
 if coalesce(p_valor,0)<=0 or p_valor<(select compra_minima from parking_settings) then raise exception 'Valor da compra abaixo do mínimo'; end if;
 update parking_sessions set isencao='loja',motivo='Consumo CHINA CENTER',cupom=upper(trim(p_cupom)),valor_compra=p_valor where id=p_id and status='aberta' and isencao is null;
 if not found then raise exception 'Veículo já isento ou já saiu'; end if;
 perform log('isencao_loja',jsonb_build_object('sessao',p_id,'cupom',p_cupom,'compra',p_valor));
 insert into notifications(texto) select 'CHINA CENTER isentou '||placa from parking_sessions where id=p_id;
exception when unique_violation then raise exception 'Este cupom já foi usado';
end$$;

create function pagar(p_id uuid,p_forma text,p_valor numeric,p_motivo text default null) returns void language plpgsql security definer set search_path=pc,public as $$
declare s parking_sessions; d numeric;
begin
 perform exigir('admin','cobrador');
 select * into s from parking_sessions where id=p_id and status='aberta' for update;
 if not found then raise exception 'Sessão encerrada'; end if;
 d:=devido(s);
 if d=0 then raise exception 'Nada a pagar'; end if;
 if p_forma='cortesia' then p_valor:=0; end if;
 if p_valor is null or p_valor>d then raise exception 'Valor mudou, atualize a tela'; end if;
 if p_valor<d then
  if not exists(select 1 from profiles where id=auth.uid() and (role='admin' or pode_desconto)) then raise exception 'Desconto não autorizado'; end if;
  if coalesce(p_motivo,'')='' then raise exception 'Informe o motivo'; end if;
  update parking_sessions set isencao=case when p_forma='cortesia' then 'cortesia' else 'desconto' end,motivo=p_motivo where id=p_id;
 end if;
 insert into payments(session_id,valor,forma,por) values(p_id,p_valor,p_forma,auth.uid());
 perform log('pagamento',jsonb_build_object('sessao',p_id,'valor',p_valor,'forma',p_forma,'motivo',p_motivo));
end$$;

create function registrar_saida(p_id uuid) returns void language plpgsql security definer set search_path=pc,public as $$
declare s parking_sessions;
begin
 perform exigir('admin','cobrador');
 select * into s from parking_sessions where id=p_id and status='aberta' for update;
 if not found then raise exception 'Saída já registrada'; end if;
 if devido(s)>0 then raise exception 'Há valor pendente'; end if;
 update parking_sessions set status='finalizada',saida=now(),saida_por=auth.uid() where id=p_id;
 perform log('saida',jsonb_build_object('placa',s.placa));
end$$;

create function estornar(p_pagamento uuid,p_motivo text) returns void language plpgsql security definer set search_path=pc,public as $$
declare sid uuid;
begin
 perform exigir('admin','cobrador');
 if not exists(select 1 from profiles where id=auth.uid() and (role='admin' or pode_estorno)) or coalesce(p_motivo,'')='' then raise exception 'Estorno exige autorização e motivo'; end if;
 update payments set estornado_em=now(),estornado_por=auth.uid(),motivo_estorno=p_motivo where id=p_pagamento and estornado_em is null returning session_id into sid;
 if sid is null then raise exception 'Pagamento não encontrado'; end if;
 update parking_sessions set isencao=null where id=sid and isencao in('cortesia','desconto');
 perform log('estorno',jsonb_build_object('pagamento',p_pagamento,'motivo',p_motivo));
end$$;

create function valida_capacidade() returns trigger language plpgsql security definer set search_path=pc,public as $$begin if new.capacidade<(select count(*) from parking_sessions where status='aberta') then raise exception 'Capacidade menor que a ocupação'; end if; perform log('configuracao',to_jsonb(new)); return new; end$$;
create trigger cap before update on parking_settings for each row execute function valida_capacidade();

do $$declare t text; begin foreach t in array array['profiles','parking_settings','vehicles','parking_sessions','payments','pricing_rules','notifications','audit_logs'] loop execute format('alter table %I enable row level security',t); end loop; end$$;
create policy p on profiles for select using(id=auth.uid() or meu_papel()='admin');
create policy a on profiles for update using(meu_papel()='admin');
create policy p on parking_settings for select using(meu_papel() is not null);
create policy a on parking_settings for update using(meu_papel()='admin');
create policy p on pricing_rules for all using(meu_papel()='admin');
create policy p on vehicles for select using(meu_papel() in('admin','entrada','cobrador'));
create policy p on parking_sessions for select using(meu_papel() is not null);
create policy p on payments for select using(meu_papel() in('admin','cobrador'));
create policy p on notifications for select using(meu_papel() is not null);
create policy p on audit_logs for select using(meu_papel()='admin');
alter publication supabase_realtime add table parking_sessions,payments,notifications;

insert into pc.profiles(id,nome) select id,email from auth.users;
grant usage on schema pc to authenticated;
grant select,insert,update,delete on all tables in schema pc to authenticated;
commit;

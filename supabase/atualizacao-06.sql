begin;
alter table pc.parking_sessions add column if not exists lancado_por text;
alter policy pc_notas_envio on storage.objects with check(bucket_id='notas' and pc.meu_papel() in('admin','gerente','loja','cobrador'));
do $$
declare f text;
begin
 select pg_get_functiondef(oid) into f from pg_proc where proname='isentar_loja' and pronamespace='pc'::regnamespace and 'p_chave'=any(proargnames);
 if f is null then raise exception 'Rode antes o atualizacao-05.sql'; end if;
 if position('''cobrador''' in f)=0 then execute replace(f,'''admin'',''loja''','''admin'',''loja'',''cobrador'''); end if;
end$$;
create or replace function pc.marca_lancador() returns trigger language plpgsql security definer set search_path=pc,public as $$
begin new.lancado_por:=(select nome from pc.profiles where id=auth.uid()); return new; end$$;
drop trigger if exists pc_marca_lancador on pc.parking_sessions;
create trigger pc_marca_lancador before update of foto_nota on pc.parking_sessions for each row execute function pc.marca_lancador();
notify pgrst,'reload schema';
commit;

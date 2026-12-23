"""Self-check archive/path/hash guards without touching application volumes."""
import io
import hashlib
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch,Mock
from urllib.error import HTTPError
from phase7_ops import Ops,inspect_archive,verify_references,canonical_schema_definition,read_env

class OpsTests(unittest.TestCase):
    def test_media_gc_includes_tombstoned_assets_and_keeps_existing_storage_guards(self):
        ops = Ops.__new__(Ops)
        legacy_id = '10000000-0000-0000-0000-000000000001'
        asset_id = '10000000-0000-0000-0000-000000000002'
        legacy_path = f'{legacy_id}/{legacy_id}.png'
        asset_path = f'user_avatar/{asset_id}.jpg'
        candidates = [
            {'id': legacy_id, 'path': legacy_path},
            {'id': asset_id, 'path': asset_path, 'source': 'media_assets'},
        ]
        responses = [json.dumps(candidates[:1]), 't', json.dumps(candidates[1:])]
        ops.require_database = Mock()
        ops.sql = Mock(side_effect=responses)
        ops.cc = Mock(return_value=b'')
        ops.backup = Mock()
        ops.volume = Mock(return_value='qa_media_storage')
        ops.run = Mock()
        self.assertEqual(ops.gc_media()['candidates'], candidates)
        asset_query = ops.sql.call_args.args[0]
        for condition in ('a.deleted_at <', 'u.avatar_media_id=a.id', 'c.logo_media_id=a.id', 'c.cover_media_id=a.id', 'a.public_url'):
            self.assertIn(condition, asset_query)
        ops.backup.assert_not_called()
        ops.run.assert_not_called()

        events = Mock()
        events.attach_mock(ops.backup, 'backup')
        events.attach_mock(ops.sql, 'sql')
        events.attach_mock(ops.run, 'run')
        ops.sql.side_effect = [*responses, '']
        self.assertEqual(ops.gc_media(apply=True)['deleted'], 2)
        self.assertEqual([call[0] for call in events.mock_calls], ['sql', 'sql', 'sql', 'backup', 'sql', 'run'])
        self.assertIn(f"DELETE FROM media_objects WHERE id IN ('{legacy_id}')", ops.sql.call_args.args[0])
        self.assertIn(f"DELETE FROM media_assets WHERE id IN ('{asset_id}')", ops.sql.call_args.args[0])
        self.assertEqual(ops.run.call_args.args[0][-2:], [legacy_path, asset_path])

        ops.backup.reset_mock()
        ops.run.reset_mock()
        unsafe = dict(candidates[1], path='../user_avatar/' + asset_id + '.jpg')
        ops.sql.side_effect = [responses[0], 't', json.dumps([unsafe])]
        with self.assertRaisesRegex(ValueError, 'Unsafe GC object key'):
            ops.gc_media(apply=True)
        ops.backup.assert_not_called()
        ops.run.assert_not_called()

    def test_restore_legacy_format2_with_media_assets(self):
        ops, directory, _ = self.backup_fixture(running=False)
        ops.backup(directory)
        manifest = json.loads((directory / 'manifest.json').read_text())
        manifest.pop('reference_inventory_version')
        png = b'legacy-image'
        with tarfile.open(directory / 'media.tar.gz', 'w:gz') as archive:
            member = tarfile.TarInfo('user_avatar/qa.png')
            member.size = len(png)
            archive.addfile(member, io.BytesIO(png))
        manifest['objects']['media'] = inspect_archive(directory / 'media.tar.gz')
        manifest['files']['media.tar.gz'] = hashlib.sha256((directory / 'media.tar.gz').read_bytes()).hexdigest()
        (directory / 'manifest.json').write_text(json.dumps(manifest))
        ops.references.return_value = {'cv': [], 'media': [
            {'source': 'media_assets', 'path': 'user_avatar/qa.png', 'size': len(png)}]}
        ops.cc = Mock(return_value=b'')
        def run(command):
            if command[:3] == ['docker', 'volume', 'ls']:
                return b''
            if 'tar' in command and '-' in command:
                kind = 'media' if 'qa-project_media_storage:/source:ro' in command else 'cv'
                return (directory / (kind + '.tar.gz')).read_bytes()
            return b''
        ops.project = 'qa-project'
        ops.run = run
        self.assertTrue(ops.restore(directory)['before_boot_equality'])
        ops.references.return_value['media'][0]['size'] += 1
        with self.assertRaisesRegex(ValueError, 'size mismatch'):
            ops.restore(directory)

    def test_wrong_owner_binding_is_rejected_during_reference_inventory(self):
        ops = Ops.__new__(Ops)
        ops.sql = Mock(side_effect=['[]', '[]', 't', '1'])
        with self.assertRaisesRegex(ValueError, 'Invalid media asset ownership'):
            ops.references()

    def test_wrong_owner_media_binding_aborts_backup_without_pass_manifest(self):
        ops, directory, calls = self.backup_fixture()
        ops.references.side_effect = ValueError('Invalid media asset ownership')
        with self.assertRaisesRegex(ValueError, 'ownership'):
            ops.backup(directory)
        self.assertFalse((directory/'manifest.json').exists())
        self.assertIn(('start','--wait','--wait-timeout','180','backend'), calls)

    def test_v14_missing_asset_table_blocks_backup_before_volume_access(self):
        ops = Ops.__new__(Ops)
        ops.sql = Mock(side_effect=[json.dumps({'history': True, 'media': True}),
                                    json.dumps({'version': '15', 'failed': False}), 'f'])
        ops.volume = Mock()
        with self.assertRaisesRegex(ValueError, 'missing media_assets'):
            ops.require_format2()
        ops.volume.assert_not_called()

    def test_v14_asset_must_exist_with_recorded_size(self):
        ref = {'source':'media_assets','path':'user_avatar/a.png','size':3}
        objects = {ref['path']:{'size':3,'sha256':hashlib.sha256(b'abc').hexdigest()}}
        verify_references([ref], objects, '/data/media/')
        for inventory in ({}, {ref['path']:{'size':2}}):
            with self.assertRaises(ValueError):
                verify_references([ref], inventory, '/data/media/')

    def test_env_reader_preserves_quoted_values_and_rejects_malformed_assignments(self):
        with tempfile.TemporaryDirectory() as directory:
            env=Path(directory)/'qa.env'
            env.write_text("\ufeff# private fixture\n KEY = 'a=b # literal'\nEMPTY=\n",encoding='utf-8')
            self.assertEqual(read_env(env),{'KEY':'a=b # literal','EMPTY':''})
            for malformed in ('KEY="unclosed','missing-equals','=empty-key'):
                env.write_text(malformed,encoding='utf-8')
                with self.assertRaises(ValueError):read_env(env)
    def test_seed_does_not_swallow_missing_company_list_or_company_conflict(self):
        for failure in ('list','create'):
            with tempfile.TemporaryDirectory() as directory:
                env=Path(directory)/'qa.env';env.write_text('GK_SEED_PASSWORD="Test-Only-Password42!"\n')
                ops=Ops.__new__(Ops);ops.env_file=str(env);ops.require_database=Mock();ops.base_url=Mock(return_value='http://127.0.0.1:1/api')
                def call(request,timeout):
                    path=request.full_url.removeprefix('http://127.0.0.1:1/api')
                    if path.endswith('/register'):raise HTTPError(request.full_url,409,'fixture',{},None)
                    if path.endswith('/login'):
                        self.assertEqual(json.loads(request.data)['password'],'Test-Only-Password42!')
                        return io.BytesIO(b'{"access_token":"synthetic"}')
                    if path=='/v1/companies' and request.method=='GET' and failure=='create':return io.BytesIO(b'[]')
                    raise HTTPError(request.full_url,404 if failure=='list' else 409,'fixture',{},None)
                with patch.dict('os.environ',{'GK_SEED_PASSWORD':''}),patch('phase7_ops.urlopen',side_effect=call):
                    with self.assertRaisesRegex(RuntimeError,'Seed HTTP request failed: '+('GET' if failure=='list' else 'POST')):
                        ops.seed()
    def archive(self,name='cv.pdf',kind=tarfile.REGTYPE):
        directory=tempfile.TemporaryDirectory();self.addCleanup(directory.cleanup)
        path=Path(directory.name)/'test.tar.gz'
        with tarfile.open(path,'w:gz') as archive:
            info=tarfile.TarInfo(name);info.type=kind
            if kind==tarfile.REGTYPE:info.size=3;archive.addfile(info,io.BytesIO(b'abc'))
            else:info.linkname='/etc/passwd';archive.addfile(info)
        return path
    def test_archive_reference_integrity(self):
        objects=inspect_archive(self.archive())
        verify_references([{'path':'/data/cv/cv.pdf','size':3,'sha256':hashlib.sha256(b'abc').hexdigest()}],objects,'/data/cv/')
    def test_missing_corrupt_wrong_size_references_fail(self):
        objects=inspect_archive(self.archive())
        for ref in [{'path':'missing.pdf','size':3,'sha256':'0'*64},{'path':'cv.pdf','size':4,'sha256':hashlib.sha256(b'abc').hexdigest()},{'path':'cv.pdf','size':3,'sha256':'0'*64}]:
            with self.assertRaises(ValueError):verify_references([ref],objects,'/data/cv/')
    def test_unsafe_archive_members_fail(self):
        for name,kind in [('../escape',tarfile.REGTYPE),('/absolute',tarfile.REGTYPE),('link',tarfile.SYMTYPE),('hard',tarfile.LNKTYPE)]:
            with self.assertRaises(ValueError):inspect_archive(self.archive(name,kind))
    def test_unsafe_reference_paths_fail(self):
        for name in ['../escape','/etc/passwd','a/../b','a\\b','a//b']:
            with self.assertRaises(ValueError):verify_references([{'path':name,'size':3,'sha256':'a'*64}],{},'/data/cv/')
    def test_project_guards_run_before_any_docker_command(self):
        with patch.object(Ops,'run',return_value=b'') as run:
            for project in ['matchajob-prod','matchajob-live-test','other-test','matchajob-official']:
                with self.assertRaises(ValueError):Ops(project,'.env.example')
            run.assert_not_called()
    def test_restore_equivalent_array_casts_have_same_definition(self):
        original="CHECK ((role)::text = ANY ((ARRAY['candidate'::character varying, 'employer'::character varying])::text[]))"
        restored="CHECK ((role)::text = ANY (ARRAY[('candidate'::character varying)::text, ('employer'::character varying)::text]))"
        self.assertEqual(canonical_schema_definition(original),canonical_schema_definition(restored))
        self.assertEqual(canonical_schema_definition('CREATE INDEX i ON t(x) WHERE '+original),canonical_schema_definition('CREATE INDEX i ON t(x) WHERE '+restored))
    def test_canonicalization_retains_changed_values_types_and_fk(self):
        original="CHECK (role = ANY (ARRAY[('candidate'::character varying)::text]))"
        changed=original.replace('candidate','admin')
        self.assertNotEqual(canonical_schema_definition(original),canonical_schema_definition(changed))
        for definition in ['FOREIGN KEY (owner_id) REFERENCES users(id)',"CHECK (x = ANY (ARRAY[(1::integer)::text]))"]:
            self.assertEqual(canonical_schema_definition(definition),definition)

    def test_base_url_uses_configured_internal_backend_port(self):
        ops=Ops.__new__(Ops)
        def cc(*args):
            if args==('exec','-T','backend','printenv','BACKEND_CONTAINER_PORT'):return b'8090\n'
            if args==('port','backend','8090'):return b'0.0.0.0:8096\n'
            self.fail('Unexpected Compose port lookup: '+str(args))
        ops.cc=cc
        self.assertEqual(ops.base_url(),'http://127.0.0.1:8096/api')

    def test_base_url_rejects_invalid_container_port_before_lookup(self):
        for value in (b'',b'not-a-port',b'0',b'65536'):
            ops=Ops.__new__(Ops);ops.cc=Mock(return_value=value)
            with self.assertRaisesRegex(ValueError,'configured backend port'):ops.base_url()
            self.assertEqual(ops.cc.call_args_list,[unittest.mock.call('exec','-T','backend','printenv','BACKEND_CONTAINER_PORT')])

    def backup_fixture(self,running=True,restart_error=False):
        temp=tempfile.TemporaryDirectory();self.addCleanup(temp.cleanup)
        directory=Path(temp.name)/'backup';ops=Ops.__new__(Ops);ops.project='matchajob-gk-test-unit'
        ops.require_database=Mock();ops.volume=Mock(return_value='qa-volume')
        ops.require_format2=Mock(return_value={'schema_version':'13','volumes':{'cv':'qa-cv','media':'qa-media'}})
        ops.references=Mock(return_value={'cv':[],'media':[]})
        ops.fingerprint=Mock(return_value={'tables':{},'schema':{}})
        calls=[];state={'running':running}
        def cc(*args):
            calls.append(args)
            if args==('ps','-q','backend'):return b'qa-backend' if state['running'] else b''
            if args==('stop','backend'):state['running']=False
            if args[0]=='cp':(directory/'postgres.dump').write_bytes(b'qa-dump')
            if args[0]=='start':
                if restart_error:raise RuntimeError('QA writer restart failure')
                state['running']=True
            return b''
        def run(args):
            name=next(a.removeprefix('/backup/') for a in args if a.startswith('/backup/') and a.endswith('.tar.gz'))
            with tarfile.open(directory/name,'w:gz'):pass
            return b''
        ops.cc=cc;ops.run=run
        return ops,directory,calls

    def test_missing_v14_asset_aborts_backup_and_recovers_writer(self):
        ops, directory, calls = self.backup_fixture()
        ops.require_format2.return_value['schema_version'] = '14'
        ops.references.return_value['media'] = [
            {'source':'media_assets', 'path':'user_avatar/missing.png', 'size':3}]
        with self.assertRaisesRegex(ValueError, 'Missing/corrupt media asset'):
            ops.backup(directory)
        self.assertFalse((directory/'manifest.json').exists())
        self.assertIn(('start','--wait','--wait-timeout','180','backend'), calls)

    def test_backup_restart_failure_never_publishes_completed_manifest(self):
        ops,directory,calls=self.backup_fixture(restart_error=True)
        with self.assertRaisesRegex(RuntimeError,'restart failure'):ops.backup(directory)
        self.assertFalse((directory/'manifest.json').exists())
        self.assertTrue((directory/'postgres.dump').exists())
        self.assertTrue((directory/'cv.tar.gz').exists())

    def test_backup_waits_for_writer_health_before_publishing_manifest(self):
        ops,directory,calls=self.backup_fixture()
        self.assertEqual(ops.backup(directory)['status'],'PASS')
        self.assertIn(('start','--wait','--wait-timeout','180','backend'),calls)
        self.assertTrue((directory/'manifest.json').is_file())

    def test_offline_backup_preserves_stopped_writer(self):
        ops,directory,calls=self.backup_fixture(running=False)
        self.assertEqual(ops.backup(directory)['status'],'PASS')
        self.assertFalse(any(c[0] in ('start','stop') for c in calls))

    def test_restore_requires_all_artifact_checksums_before_any_docker_write(self):
        ops,directory,calls=self.backup_fixture(running=False)
        ops.backup(directory)
        saved=json.loads((directory/'manifest.json').read_text('utf-8'))
        for missing in ('postgres.dump','cv.tar.gz','media.tar.gz'):
            manifest={**saved,'files':{k:v for k,v in saved['files'].items() if k!=missing}}
            (directory/'manifest.json').write_text(json.dumps(manifest),encoding='utf-8')
            with patch.object(ops,'run',side_effect=AssertionError('Docker must not be called')) as run:
                with self.assertRaisesRegex(ValueError,'artifact checksum set'):ops.restore(directory)
                run.assert_not_called()

    def test_v12_backup_is_rejected_before_output_or_writer_mutation(self):
        for media_present in (False,True):
            ops,directory,calls=self.backup_fixture()
            del ops.require_format2
            ops.sql=Mock(side_effect=[json.dumps({'history':True,'media':media_present}),json.dumps({'version':'12','failed':False})])
            with self.assertRaisesRegex(ValueError,'pinned V12'):ops.backup(directory)
            self.assertFalse(directory.exists());self.assertEqual(calls,[])
            ops.volume.assert_not_called()

    def test_v13_missing_storage_or_table_is_not_accepted_as_legacy(self):
        for missing in ('cv','media','table'):
            ops,directory,calls=self.backup_fixture();del ops.require_format2
            ops.sql=Mock(side_effect=[json.dumps({'history':True,'media':missing!='table'}),json.dumps({'version':'13','failed':False})])
            def volume(name):
                if name==missing+'_storage':raise ValueError('Missing '+name)
                return 'qa-volume'
            ops.volume.side_effect=volume
            with self.assertRaises(ValueError):ops.backup(directory)
            self.assertFalse(directory.exists());self.assertEqual(calls,[])

    def test_format2_preflight_checks_history_and_required_volumes(self):
        ops=Ops.__new__(Ops);ops.volume=Mock(side_effect=['qa-cv','qa-media'])
        ops.sql=Mock(side_effect=[json.dumps({'history':True,'media':True}),json.dumps({'version':'13','failed':False})])
        self.assertEqual(ops.require_format2(),{'schema_version':'13','volumes':{'cv':'qa-cv','media':'qa-media'}})
        self.assertEqual(ops.volume.call_args_list,[unittest.mock.call('cv_storage'),unittest.mock.call('media_storage')])
        for tables,history in [({'history':False,'media':False},None),({'history':True,'media':True},{'version':'13','failed':True})]:
            ops.sql=Mock(side_effect=[json.dumps(tables),json.dumps(history)])
            with self.assertRaises(ValueError):ops.require_format2()

if __name__=='__main__':unittest.main(verbosity=2)

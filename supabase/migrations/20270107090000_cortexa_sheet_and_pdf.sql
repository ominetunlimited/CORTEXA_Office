-- CORTEXA Sheet and PDF: accept the spreadsheet editor's file type, and keep search text current.
create or replace function private.doc_mime_ok(p_mime text)
returns boolean language sql immutable set search_path = '' as $$
  select p_mime = any (array[
    'application/pdf','text/plain','text/csv','text/markdown','application/rtf',
    'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.oasis.opendocument.text','application/vnd.oasis.opendocument.spreadsheet',
    'image/jpeg','image/png','image/tiff','image/webp','application/zip',
    'application/vnd.cortexa.word+json','application/vnd.cortexa.sheet+json'])
$$;

drop trigger if exists document_versions_editor_text on public.document_versions;
create trigger document_versions_editor_text
  after update of state on public.document_versions
  for each row when (new.state = 'stored' and old.state = 'pending' and new.body_text is not null
                     and new.mime in ('application/vnd.cortexa.word+json','application/vnd.cortexa.sheet+json','application/pdf'))
  execute function private.sync_editor_body_text();

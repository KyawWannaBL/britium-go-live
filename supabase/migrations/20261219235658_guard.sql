DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261219235658. Stop and verify migration history before proceeding.' USING ERRCODE = 'P0001', HINT = 'Do not reset or mark missing versions as applied.';
END;
$guard$;

DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20260412000000. Stop and verify migration history before proceeding.';
END;
$guard$;

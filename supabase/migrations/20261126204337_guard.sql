DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261126204337. Stop and verify migration history before proceeding.';
END;
$guard$;

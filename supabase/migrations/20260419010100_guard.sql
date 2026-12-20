DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20260419010100. Stop and verify migration history before proceeding.';
END;
$guard$;

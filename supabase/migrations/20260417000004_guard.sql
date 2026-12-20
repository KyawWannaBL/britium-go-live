DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20260417000004. Stop and verify migration history before proceeding.';
END;
$guard$;

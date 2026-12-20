DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20260417000001. Stop and verify migration history before proceeding.';
END;
$guard$;

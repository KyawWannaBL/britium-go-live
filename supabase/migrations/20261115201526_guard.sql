DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261115201526. Stop and verify migration history before proceeding.';
END;
$guard$;

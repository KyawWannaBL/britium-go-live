DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261219180121. Stop and verify migration history before proceeding.';
END;
$guard$;

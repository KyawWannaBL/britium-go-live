import { useEffect, useState } from "react";

type PortraitClient = { rpc: (fn: "be_my_personnel_portrait_v1") => PromiseLike<{
  data: { portrait?: string } | null;
  error: unknown;
}> };

export function usePersonnelPortrait(client: unknown, owner: string) {
  const [photo, setPhoto] = useState<{ owner: string; image: string }>();
  useEffect(() => {
    if (!owner || !client) return;
    let current = true;
    void Promise.resolve((client as PortraitClient).rpc("be_my_personnel_portrait_v1")).then(({ data, error }) => {
      if (current) setPhoto(!error && data?.portrait ? { owner, image: data.portrait } : undefined);
    }, () => { if (current) setPhoto(undefined); });
    return () => { current = false; };
  }, [client, owner]);
  return photo?.owner === owner ? photo.image : undefined;
}

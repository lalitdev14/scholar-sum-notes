import { useQuery } from "@tanstack/react-query";
import { useOnline } from "@/lib/offline/engine";
import { isFreshSincePageLoad, studyAccessQueryOptions } from "@/lib/study-access";
import { isStudyOpen, studyView } from "@/lib/study-settings";

/** Whether to show study mode (see `studyView`). */
export function useStudyAccess() {
  const query = useQuery(studyAccessQueryOptions());
  const online = useOnline();
  const view = studyView({
    access: query.data,
    fresh: query.data !== undefined && isFreshSincePageLoad(query.dataUpdatedAt),
    online,
    failed: query.isError,
  });
  return {
    view,
    access: query.data,
    retry: () => void query.refetch(),
    open: view === "open",
    /** Was open last time: links keep their place, unseen, until the server says it still is. */
    likely: view === "checking" && isStudyOpen(query.data),
  };
}

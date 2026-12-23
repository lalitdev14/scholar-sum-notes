/** Browser side of study mode's off switch: is it open to the signed-in person? */
import { queryOptions } from "@tanstack/react-query";
import { getStudyAccess } from "@/lib/study.functions";

export const STUDY_ACCESS_KEY = ["study-access"] as const;

/** When this page was loaded: an answer kept on the device from before it is asked again. */
const pageStart = Date.now();
export const isFreshSincePageLoad = (updatedAt: number) => updatedAt >= pageStart;

export const studyAccessQueryOptions = () =>
  queryOptions({
    queryKey: STUDY_ACCESS_KEY,
    staleTime: (query) => (isFreshSincePageLoad(query.state.dataUpdatedAt) ? 60_000 : 0),
    retry: 1,
    queryFn: () => getStudyAccess(),
  });

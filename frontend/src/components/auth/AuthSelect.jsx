import { forwardRef } from "react";
import MatchaSelect from "../common/MatchaSelect";

/**
 * AuthSelect — wrapper của MatchaSelect cho luồng Authentication & Onboarding.
 * Đảm bảo một nguồn chân lý duy nhất cho mọi Combobox trên toàn hệ thống MatchaJob.
 */
const AuthSelect = forwardRef(function AuthSelect(props, ref) {
  return <MatchaSelect ref={ref} size="md" {...props} />;
});

export default AuthSelect;

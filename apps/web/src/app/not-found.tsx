// S15 404(01장 1.12.2 NOT_FOUND): Next 기본 영문 화면 대신 공통 오류 화면.
import { ErrorScreen } from "./_components/error-screen";

export default function NotFound() {
  return <ErrorScreen code="NOT_FOUND" />;
}

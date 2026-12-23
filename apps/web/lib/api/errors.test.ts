import { AxiosError, type AxiosResponse } from "axios";
import { expect, test } from "vitest";
import {
  ApiError,
  getErrorMessage,
  NETWORK_ERROR_MESSAGE,
} from "@/lib/api/errors";

function axiosError(data: unknown) {
  return new AxiosError("Request failed", "ERR", undefined, undefined, {
    data,
    status: 400,
  } as AxiosResponse);
}

test.each([
  ["the current format", axiosError({ error: "Too big", code: "X" }), "Too big"],
  ["the old format", axiosError({ error: { message: "Old" } }), "Old"],
  ["a body that is not JSON", axiosError("<html>502</html>"), "Fallback"],
  ["an empty body", axiosError(undefined), "Fallback"],
  ["no response", new AxiosError("Network Error"), NETWORK_ERROR_MESSAGE],
  ["our own error", new ApiError("Told you"), "Told you"],
  ["a programming error", new TypeError("x is undefined"), "Fallback"],
  ["a thrown string", "boom", "Fallback"],
])("getErrorMessage handles %s", (_, error, expected) => {
  expect(getErrorMessage(error, "Fallback")).toBe(expected);
});

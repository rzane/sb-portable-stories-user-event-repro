import { useState } from "react";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
// Passes if userEvent comes from Storybook's own bundled copy instead:
// import { userEvent } from "storybook/test";
import { expect, test } from "vitest";

import { composeStory, setProjectAnnotations } from "@storybook/react-vite";

setProjectAnnotations([]);

// A controlled input. React upper-cases whatever you type.
const UpperCaseInput = () => {
  const [value, setValue] = useState("");
  return <input value={value} onChange={(e) => setValue(e.target.value.toUpperCase())} />;
};

const Default = composeStory({}, { component: UpperCaseInput });

test("typing into a story fires React onChange", async () => {
  const user = userEvent.setup();

  await Default.run(); // Breaks `@testing-library/user-event`

  const inputElement = screen.getByRole<HTMLInputElement>("textbox");
  await user.type(inputElement, "abc");

  expect(inputElement.value).toBe("ABC");
});

/** Whether a piece of text shows an amount of money: "$1,025.00", "−$250", "$ 40". Not a lone "$" or "R / $". */
export const showsMoney = (text: string): boolean => /\$\s?[\d.]/.test(text);

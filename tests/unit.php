<?php

require dirname(__DIR__) . '/config/helpers.php';

// Exercise the validation helpers directly without a database or web server.
function validationStatus(callable $validate): int
{
    try {
        $validate();
        return 200;
    } catch (RequestError $error) {
        return $error->getCode();
    }
}

function paginationFor(array $query): array
{
    $original = $_GET;
    $_GET = $query;
    try {
        return pagination();
    } finally {
        $_GET = $original;
    }
}

$cases = [
    'Trim Unicode boundary spaces and keep internal spaces' => [
        fn() => textField(['name' => "\u{2003}Renée  Lin\u{00A0}"], 'name', 10), 'Renée  Lin',
    ],
    'Count multibyte text by characters' => [
        fn() => textField(['name' => 'é李'], 'name', 2), 'é李',
    ],
    'Reject text one character over the limit' => [
        fn() => validationStatus(fn() => textField(['name' => 'é李a'], 'name', 2)), 422,
    ],
    'Normalize omitted optional text to an empty string' => [
        fn() => textField([], 'description', 20, false), '',
    ],
    'Accept February 29 in a leap year' => [fn() => dateField('2024-02-29', 'date'), '2024-02-29'],
    'Reject February 29 in a non-leap century' => [
        fn() => validationStatus(fn() => dateField('1900-02-29', 'date')), 422,
    ],
    'Reject a date in year zero' => [fn() => validationStatus(fn() => dateField('0000-01-01', 'date')), 422],
    'Reject a non-padded date' => [fn() => validationStatus(fn() => dateField('2024-2-09', 'date')), 422],
    'Keep the smallest positive target as decimal text' => [fn() => positiveDecimal('0.01', 'target'), '0.01'],
    'Accept the maximum database decimal' => [fn() => positiveDecimal('99999999.99', 'target'), '99999999.99'],
    'Reject a target larger than the database decimal' => [
        fn() => validationStatus(fn() => positiveDecimal('100000000', 'target')), 422,
    ],
    'Return default page and limit without query parameters' => [fn() => paginationFor([]), [1, 20]],
    'Accept the documented page and limit caps' => [
        fn() => paginationFor(['page' => '1000000', 'limit' => '100']), [1000000, 100],
    ],
    'Reject page numbers beyond the cap' => [
        fn() => validationStatus(fn() => paginationFor(['page' => '1000001'])), 422,
    ],
    'Reject array pagination parameters' => [
        fn() => validationStatus(fn() => paginationFor(['limit' => ['10']])), 422,
    ],
];

$passed = 0;
$failed = 0;
foreach ($cases as $name => [$test, $expected]) {
    try {
        if ($test() !== $expected) {
            throw new RuntimeException('Unexpected result.');
        }
        echo "PASS: $name\n";
        $passed++;
    } catch (Throwable $error) {
        fwrite(STDERR, "FAIL: $name. " . $error->getMessage() . "\n");
        $failed++;
    }
}
echo "Unit checks: $passed passed, $failed failed.\n";
exit($failed === 0 ? 0 : 1);

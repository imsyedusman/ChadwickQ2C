### [default](https://api-explorer.se.com/en/api/product-netprice-v1?utm_source=chatgpt.com#/default)

Product Net Price for a specific Product reference

| Name | Description |
|----------------------------------------|--------------------------------|
| catalog-number *<br>string<br>(query) | Product Reference |
| quantity *<br>integer<br>(query) | Quantity<br>_Default value_ : 20 |
| currency-code<br>string<br>(query) | Currency |
| customer-id<br>string<br>(query) | Customer ID |
| price-date<br>string($date)<br>(query) | Price Date |

#### Responses

| Code | Description | Links |
|------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|----------|
| 200 | OK. The request has succeeded. Please proceed with parsing the response.<br>Media type<br>Controls `Accept` header.<br>Examples<br>```<br>{<br>"catalogNumber": "99887766",<br>"productNumber": "3389110348873",<br>"productDescription": "CONTATOR TRIPOLAR 9A 1NA+1NF 220VCA",<br>"quantity": 10,<br>"netPrice": 20.52,<br>"totalNetPrice": 785.61,<br>"currencyCode": "BRL",<br>"priceDate": "2022-04-06T11:04:38Z",<br>"minOrderQuantity": 1,<br>"customsCode": "8536699099",<br>"warningMessages": [],<br>"errorMessages": []<br>}<br>``` | _No links_ |
| 400 | Request is invalid and cannot be processed due one or more issues such as syntax errors, missing required fields, out of range values, conflicting query parameters, or unknown URI.<br>Media type<br>Examples<br>```<br>{<br>"code": "BAD_REQUEST",<br>"userMessage": "Request is invalid and cannot be processed due one or more issues such as syntax errors, missing required fields, out of range values, conflicting query parameters, or unknown URI.",<br>"developerMessage": "Request content is malformed or exceeded structural limits",<br>"moreInfo": "https://example.com/error/123"<br>}<br>``` | _No links_ |
| 401 | The client is not authorized to perform this request because its identity has not yet been established, or the token is invalid or has expired.<br>Media type<br>Examples<br>```<br>{<br>"code": "UNAUTHORIZED",<br>"userMessage": "The client is not authorized to perform this request because its identity has not yet been established, or the token is invalid or has expired.",<br>"developerMessage": "Invalid Access Token",<br>"moreInfo": "https://example.com/error/123"<br>}<br>``` | _No links_ |
| 403 | The client does not have permission to perform the requested action e.g. POST or DELETE.<br>Media type<br>Examples<br>```<br>{<br>"code": "FORBIDDEN",<br>"userMessage": "The client does not have permission to perform the requested action e.g. POST or DELETE.",<br>"developerMessage": "Http verb DELETE is not supported for path suffix /installed-products/track",<br>"moreInfo": "https://example.com/error/123"<br>}<br>``` | _No links_ |
| 404 | Requested resource does not exist on the server. It is assumed that the URI is valid for this type of resource.<br>Media type<br>Examples<br>```<br>{<br>"code": "NOT_FOUND",<br>"userMessage": "Requested resource does not exist on the server. It is assumed that the URI is valid for this type of resource.",<br>"developerMessage": "Records not found",<br>"moreInfo": "https://example.com/error/123"<br>}<br>``` | _No links_ |
| 429 | Number of requests has exceeded the client's rate limits.<br>Media type<br>Examples<br>```<br>{<br>"code": "TOO_MANY_REQUESTS",<br>"userMessage": "Number of requests has exceeded the client’s rate limits.",<br>"developerMessage": "Spike arrest violation",<br>"moreInfo": "https://example.com/error/123"<br>}<br>``` | _No links_ |
| 500 | Requested operation encountered an unexpected server error.<br>Media type<br>Examples<br>```<br>{<br>"code": "INTERNAL_SERVER_ERROR",<br>"userMessage": "Requested operation encountered an unexpected server error.",<br>"developerMessage": "Target service is unavailable, please try again later.",<br>"moreInfo": "https://example.com/error/123"<br>}<br>``` | _No links_ |

#### Schemas

{

| description: | Error response returned to the consumer when an HTTP error status has occurred. |
|------------------|---------------------------------------------------------------------------------|
| code* |  |
| userMessage* |  |
| developerMessage |  |
| moreInfo |  |
}
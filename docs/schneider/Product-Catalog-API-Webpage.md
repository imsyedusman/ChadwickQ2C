# Product Catalog

[Skip to operations](https://api-explorer.se.com/en/api/product-catalog-v2?utm_source=chatgpt.com#operations)

[https://api-explorer.se.com/sites/external/files/apidoc\_specs/Product-Catalog-V2-2.8.yaml](https://api-explorer.se.com/sites/external/files/apidoc_specs/Product-Catalog-V2-2.8.yaml)

The Product Catalog API provides Schneider Electric distributors and partners with the ability to retrieve product offer data. Currently, the API has the capability to- 1- All the products which are in the distributor's scope those products with other necessary information will be returned if we provide supplierid, customerid, supplierid-type, customerid-type in the path params.2- All the information related to a product will be returned through this API if we call this api with product's commercial reference, supplierid, customerid, supplierid-type, customerid-type in the path params.3- If we request the API with supplierid, customerid, supplierid-type, customerid-type, date-of-reference, change-type parameters then it will return all the products which are in the distributor's scope and if the product's creation time is greater than the date given in the date-of-reference parameter.

[DOWNLOAD SPEC](https://api-explorer.se.com/sites/external/files/apidoc_specs/Product-Catalog-V2-2.8.yaml)

**The Product Catalogue API** gives you access to comprehensive technical data for Schneider Electric products—all from a single source.

With this API, you can:

-   Retrieve the full list of products relevant to your business
-   Access detailed specs like dimensions, weight, packaging, technical features, ETIM classification, and more
-   Integrate brochures, documents, and media directly into your systems

It’s the same data source we use on our website—ready for you to use in your e-shop, ERP, or even to build your own product configurator.

**Product Catalog API – Usage Conditions and Capabilities**

The Product Catalog API allows you to retrieve product data and associated asset information. There are three types of requests available, each requiring specific parameters to be used successfully:

1.  Retrieve all products within your distributor’s scope (Product commercialized) :

      Key parameters:

-   supplierid\*
-   customerid\*
-   supplierid-type\*
-   customerid-type\*
    

2.  Retrieve detailed information about a specific product

       Key parameters:

-   product-reference
-   supplierid\*
-   customerid\*
-   supplierid-type\*
-   customerid-type\*
    

3.  Retrieve Delta scope : Product added, deleted or updated since a specific date

       Key parameters:

-   supplierid\*
-   customerid\*
-   supplierid-type\*
-   customerid-type\*
-   date-of-reference
-   change-type

       Only products created after the specified date-of-reference will be returned.

**Note:** supplierid, customerid, supplierid-type, customerid-type will be confirmed during the onboarding.

**Country Availability Assessment** - Catalog of countries where we have conducted performance, availability, and response time testing for this API:

-   Argentina, Australia, Austria, Belgium, Brazil, Bulgaria, Canada, Chile, Colombia, Croatia, Denmark, Ecuador, Estonia, Finland, France, Germany, Greece, Hungary, India, Indonesia, Ireland, Italy, Kazakhstan, Latvia, Lithuania, Mexico, Netherlands, New Zealand, Norway, Peru, Poland, Portugal, Romania, Serbia, Singapore, Slovenia, Spain, Sweden, Switzerland, Tanzania, Turkey, Ukraine, United Kingdom, United States and Vietnam.
    

If your country is not included in the list, please feel free to reach out to us directly or contact your designated Schneider Point of Contact (POC) to inquire about the API's accessibility in your country. 

**Authentication Requirement:** Access to the API requires OAuth authentication. See the Authentication tab at the top of this page for instructions.

**Get Products**

| **Method** | GET |
|--------------|--------------------------------------------------------------|
| **BaseURL** | https://api.se.com/v2/reference-data/product/product-catalog |
| **ResourcePath** | /products |

**QueryParams**

| **Param** | **Data-type** | **Mandatory** | **Example** | **Description** |
|----------------------|-----------|-----------|---------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| supplierid | string | Y | 99887766 | The Schneider Electric supplier identifier (Duns if available) or the one configured in the Schneider Electric product master system (delivered by your Sales contact) |
| supplierid-type | string | Y | specific | (DUNS) ID number if available, else (Specific)<br>_Available values_: specific, duns<br>_Default value_: specific |
| customerid | string | Y | 1122334455 | Your Customer identifier (Duns if available) or the one configured in the Schneider Electric product master system (delivered by your Sales contact) |
| customerid-type | string | Y | specific | (DUNS) ID number if available, else (Specific)<br>_Available values_: specific, duns<br>_Default value_: specific |
| date-of-reference | string | N | 2021-12-01 | Starting date for any changes made to product data, which is used to query for delta changes. |
| change-type | string | N | all | Type of changes of interest since the date-of-reference.<br>_Available values:_ new, update, delete, pep<br>_Default value:_ all<br>_Definition :_  <br>- New :  products added in scope<br>- update : product data updated<br>- delete : Product removed from scope<br>- pep : to use in combination with pep-data filtering, in order to retrieve the last modified digitized life cycle Assessment. |
| product-reference | string | N | QA_4659_DES_22 | One or multiple product references, entered as individual query parameters. |
| product-identifier | string | N | commercialReference | Product reference type, commercial reference or gtin.<br><br>_Available values_: commercialReference, gtin<br>_Default value_: commercialReference |
| etim-version | string | N | ETIM-9.0 | ETIM version, where ETIM is a standard for classifying product data.<br>_Available values_: ETIM-8.0, ETIM-9.0, ETIM-10.0<br>_Default value_: ETIM-9.0 |
| english-descriptions | boolean | N | true | Whether or not English descriptions are included in addition of the local language<br>_Available values:_ true,false<br>_Default value_: false |
| multi-localizations | string | N | FR/fr_FR | When available, retrieve product marketing content in language other than the local or English language, this applies to the Product short description, Long description, keywords and bullet points<br>_Available values_: upon request to your Sales contact or to the API first team  <br>_Default value:_ not applicable |
| mime-filtering | string | N | MD36 | To request Product related documentation and assets such as main or alternative Image of product, instruction sheet, user guide, certificate…<br>This filter is based on BMEcat 5.0 guidelines/Mime section.<br>_Available values:_ MD01, MD02,MD05, MD06, MD12, MD13, MD14, MD20, MD21, MD22, MD23, MD24, MD25, MD26, MD28,  MD34, MD39, MD41, MD45, MD46, MD49, MS52,MD54, MD65,MD99<br>_Default value:_ All<br>_Definition :_<br>- MD01 :  Main Image of product<br>- MD02 : Similar figure of Image of product<br>- MD05 : REACh Declaration<br>- MD06 : Energy label<br>- MD12 : Technical illustration with Dimensioned drawing<br>- MD13 : Environment label<br>- MD14 :  Instruction for use (User guide, System user guide or Quick start guide)<br>- MD20 : Image of product in real life situation<br>- MD21 :  Instruction sheet<br>- MD22 : Product Data Sheet (PDF url)<br>- MD23 : Product picture back view<br>- MD24 : Product picture bottom view<br>- MD25 : Product picture detailed view<br>- MD26 : Product picture front view<br>- MD28 : Product picture top view<br>- MD34 : technical illustration with Wiring diagram<br>- MD39 : How to video<br>- MD41 : Brochure, catalog<br>- MD45 : Promotional video<br>- MD46 :  3D or 360° viewer url<br>- MD49 :  RoHs Declaration / RoHS China Declaration (China only)<br>- MD54 : Product Environmental Profile<br>- MD52 : Declaration of Confirmity<br>- MD65 : Image of range<br>- MD99 : End of Life manual (Circular Profile) |
| data-filtering | string | N | up-selling | Product data filter to request specific set of data, by default all data is returned.<br>_Available values:_ all, etim, marketing, logistic-sales, follow-up, digital-asset-media, relationship, accessories, mandatory, select, spare-part, similar, cross-selling, up-selling, sustainability<br>_Default value_: all<br>_Definition:_ <br>- **all**: all data related to the product (this is the default option and includes the below data) <br>- **etim**: only ETIM classification, features and valuation data <br>- **marketing**: marketing product descriptions such as: Product description title, Long description, keywords, bullet points, assets <br>- **logistic-sales**: packing units data, ordering and pricing information<br>- **follow-up**: only product substitution data <br>- **relationship**: all the product relationship (except obsolete substitution)<br>- **sustainability**:  Basic environmental data available on se.com product pages<br>- **digital-asset-media**: only the mimes part for media assets (How To Video, Image of product, Image of product in real life situation, Promotional Video)<br>**Note**: When applying both data-filtering = digital-asset-media and mime-filtering, the BSL will return:<br>All media asset codes (MD codes) related to **digital-asset-media**, such as (How to Video, Image of product, Image of product in real life situation, Promotional video) Plus, any additional MD codes that fall outside the digital-asset-media category.<br>If you want to return specific Product relationship, these values can be used instead of **relationship**: <br>- **accessories**: optional product accessories <br>- **mandatory**: mandatory additional product <br>- **select**: selectable additional product that cannot be ordered alone <br>- **spare-part:** replacement parts <br>- **similar**: Schneider Electric alternative product <br>- **cross-selling**: related or complementary items <br>- **up-selling:** comparable higher-end product |
| pep-data | string | N | All | Related to Life Cycle Assessment (LCA), this filter enables the sharing of comprehensive environmental impacts data with customers. It focuses on the product environmental profile (PEP) which includes the measure of environmental impacts throughout its life cycle.<br>_Available values:_ All, Carbon footprint<br>_Default value:_ Carbon footprint<br>_Definition_ :<br>- Carbon footprint: Includes all default PEP/LCA data plus a breakdown of the product’s carbon footprint across its life cycle stages, with transparency details (e.g. PCR/PSR versions, use phase modeling)<br>- All:  Gain the most comprehensive view with over 400 attributes from our PEP digitization efforts — including full life cycle data and more — tailored for mature customers with advanced sustainability goals |

Servers

#### Schemas

{

| description: | GET /products result data. |
|-----------------|----------------------------|
| supplierID* |  |
| supplierIDType* |  |
| customerID* |  |
| customerIDType* |  |
| products |  |
}

{

| description: | Resource containing all data for an individual product. |
|-----------------------|---------------------------------------------------------|
| status |  |
| manufacturer |  |
| identifiers |  |
| descriptions |  |
| productSpecifications |  |
| orderDetails |  |
| logistics |  |
| reach |  |
| etim |  |
| substitutions |  |
| references |  |
| pricing |  |
| mimeInfos |  |
| sustainability |  |
| delta |  |
| pep |  |
| unspsc |  |
| warranty |  |
}

{

| description: | Localization of language-dependant fields |
|--------------|-------------------------------------------|
| lang* |  |
| value* |  |
}

string  
title: languageList

Define the list of language code for language dependent fields according to ISO 639-2:1998

Enum:  

string  
title: countryList  
example: FR

Define the list of country code according to ISO-3166-1

Enum:  

{

| description: | Details of pUnits |
|--------------|-------------------|
| units |  |
}

{

| name |  |
|-------|-----|
| value |  |
}

{

| lang |  |
|-------------------------|-----|
| unspscClassificationV19 |  |
| unspscClassificationV23 |  |
}

{

| lang |  |
|------------------|-----|
| warrantyBusiness |  |
}

{

| description: | Error response returned to the consumer when an HTTP error status has occurred. |
|------------------|---------------------------------------------------------------------------------|
| code |  |
| userMessage |  |
| developerMessage |  |
| moreInfo |  |
}
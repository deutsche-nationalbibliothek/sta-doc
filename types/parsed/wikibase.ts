export type ParsedStatementGroup = {
  propertyId: string;
  statements: ParsedStatement[];
}

export type ParsedStatement = {
    key: string;
    propertyId: string;
    snaktype: string;
    value: string | undefined;
    datatype: string;
    type: string;
    statementId: string;
    rank?: string;
    qualifiers: Qualifier[];
    isNew?: boolean;
  };

export type Qualifier = {
    id: string;
    propertyId: string;
    snaktype: string;
    value: string;
    datatype: string;
  };

export type StatementChange = {
    statementId: string;
    originalValue: string;
    newValue: string;
  };
  
export type QualifierChange = {
  qualifierId: string;
  originalValue: string;
  newValue: string;
}

export type IdLookup = Record<string, string>;

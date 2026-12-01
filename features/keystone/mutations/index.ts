import { mergeSchemas } from "@graphql-tools/schema";
import type { GraphQLSchema } from 'graphql';
import { operatorLoginTenant } from '../identity-bootstrap';
import { runWithTenantScope } from '../tenant-scope';
import redirectToInit from "./redirectToInit";
import { createInitialUser, createInitialUserTypeDefs } from "./createInitialUser";
import { sportsbookResolvers, sportsbookTypeDefs } from './sportsbook';
import { sportsbookFullResolvers, sportsbookFullTypeDefs } from './sportsbook-full';
import { sportsbookCheckoutResolvers, sportsbookCheckoutTypeDefs } from './sportsbook-checkout';

const graphql = String.raw;

// Staff sign-in and password reset arrive without a session, so the request has no tenant yet. These mutations name
// the account by email: its tenant is looked up first (tenant id only) and the mutation runs in that tenant's scope,
// so the account row is readable under row-level security. The password check itself is unchanged.
const EMAIL_SCOPED_MUTATIONS = ['authenticateUserWithPassword', 'sendUserPasswordResetLink', 'redeemUserPasswordResetToken'];
function scopeEmailMutations(schema: GraphQLSchema) {
  const fields = schema.getMutationType()?.getFields() ?? {};
  for (const name of EMAIL_SCOPED_MUTATIONS) {
    const field = fields[name];
    const resolve = field?.resolve;
    if (!field || !resolve) continue;
    field.resolve = async (root, args, context, info) => {
      // Keystone's password check matches the email exactly; the reset mutations lower-case it first.
      const raw = String(args?.email ?? '');
      const tenantId = (await operatorLoginTenant(context.prisma, raw)) ?? (await operatorLoginTenant(context.prisma, raw.trim().toLowerCase()));
      return runWithTenantScope(tenantId, () => resolve(root, args, context, info));
    };
  }
  return schema;
}

export function extendGraphqlSchema(baseSchema: GraphQLSchema) {
  return scopeEmailMutations(mergeSchemas({
    schemas: [baseSchema],
    typeDefs: [graphql`
      type Query {
        redirectToInit: Boolean
      }
    `, createInitialUserTypeDefs, sportsbookTypeDefs, sportsbookFullTypeDefs, sportsbookCheckoutTypeDefs],
    resolvers: [{
      Query: { 
        redirectToInit,
      },
      Mutation: {
        createInitialUser,
      },
    }, sportsbookResolvers, sportsbookFullResolvers, sportsbookCheckoutResolvers],
  }));
}
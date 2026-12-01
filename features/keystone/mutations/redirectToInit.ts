import type { Context } from '.keystone/types';
import { operatorUsersExist } from '../identity-bootstrap';

/** True only on a fresh install with no staff account yet (read through the pre-tenant lookup, so it holds under row-level security). */
async function redirectToInit(root: any, args: any, context: Context) {
  return !(await operatorUsersExist(context.prisma));
}

export default redirectToInit;

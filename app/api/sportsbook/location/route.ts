import { keystoneContext } from '@/features/keystone/context'
import { authenticateCustomerRequest } from '@/features/sportsbook/customer/auth'
import { assertCustomerMutationRequest, errorResponse, readJsonObject } from '@/features/sportsbook/customer/errors'
import { submitCustomerLocation } from '@/features/sportsbook/customer/verification'

/** A confirmed customer renews their 24-hour location decision. */
export async function POST(request: Request) {
  try {
    assertCustomerMutationRequest(request)
    const actor = await authenticateCustomerRequest(keystoneContext.prisma, request)
    const body = await readJsonObject(request)
    return Response.json(await submitCustomerLocation(keystoneContext.prisma, actor, { countryCode: body.countryCode, region: body.region, postalCode: body.postalCode, idempotencyKey: body.idempotencyKey }), { status: 201 })
  } catch (error) {
    return errorResponse(error)
  }
}

import configPromise from '@payload-config'
import { getPayload } from 'payload'

export const POST = async (request) => {
  try {
    const payload = await getPayload({ config: configPromise })
    
    // Authenticate user
    const authUser = await payload.auth({headers: request.headers})
    if (!authUser || !authUser.user) {
      return Response.json(
        { message: 'Unauthorized' }, 
        { 
          status: 401, 
          headers: {
            'Access-Control-Allow-Origin': process.env.FRONTEND_URL || 'http://localhost:3001',
            'Access-Control-Allow-Credentials': 'true',
          }
        }
      )
    }
    const user = authUser.user
    
    // Step 1: Fetch cart items for the authenticated user
    const cartItems = await payload.find({
      collection: 'cart',
      where: { user: { equals: user.id } }
    })
    
    if (!cartItems.docs || cartItems.docs.length === 0) {
      return Response.json(
        { message: 'Cart is empty' }, 
        { 
          status: 400,
          headers: {
            'Access-Control-Allow-Origin': process.env.FRONTEND_URL || 'http://localhost:3001',
            'Access-Control-Allow-Credentials': 'true',
          }
        }
      )
    }
    
    // Extract domain IDs from cart - domains are full documents, so get their IDs
    const domainIds = cartItems.docs.flatMap(item => 
      (item.domains || []).map(domain => domain.id)
    )
    
    if (domainIds.length === 0) {
      return Response.json(
        { message: 'No domains in cart' }, 
        { 
          status: 400,
          headers: {
            'Access-Control-Allow-Origin': process.env.FRONTEND_URL || 'http://localhost:3001',
            'Access-Control-Allow-Credentials': 'true',
          }
        }
      )
    }
    
    // Step 2: Get domain details from cart items
    const domainsResult = await payload.find({
      collection: 'domains',
      where: { 
        id: { in: domainIds }
      },
      limit: 100
    })
    
    const domains = domainsResult.docs
    
    if (!domains || domains.length === 0) {
      return Response.json(
        { message: 'Domains not found' }, 
        { 
          status: 404,
          headers: {
            'Access-Control-Allow-Origin': process.env.FRONTEND_URL || 'http://localhost:3001',
            'Access-Control-Allow-Credentials': 'true',
          }
        }
      )
    }
    
    const salesCreated = []
    const errors = []
    
    // Step 3: Create sale records for each domain
    for (const domain of domains) {
      try {
        // Create sale record - use domainId field name
        const saleData = {
          domainId: domain.id,
          price: domain.price || 0,
          sellerId: domain.ownedBy || null,
          buyerId: user.id,
          saleDate: new Date().toISOString()
        }
        
        const sale = await payload.create({
          collection: 'sales',
          data: saleData
        })
        
        salesCreated.push(sale)
        
        // Step 4: Delete leads for this domain
        const leadsToDelete = await payload.find({
          collection: 'leads',
          where: {
            domainId: { equals: domain.id }
          }
        })
        
        for (const lead of leadsToDelete.docs) {
          await payload.delete({
            collection: 'leads',
            id: lead.id
          })
        }
        
        // Step 5: Update domain ownership and status
        await payload.update({
          collection: 'domains',
          id: domain.id,
          data: {
            ownedBy: user.id,
            status: 'sold'
          }
        })
        
      } catch (domainError) {
        console.error(`Error processing domain ${domain.id}:`, domainError)
        errors.push({ domainId: domain.id, error: domainError.message })
      }
    }
    
    // Step 6: Clear user's cart after successful sale
    for (const cartItem of cartItems.docs) {
      try {
        await payload.delete({
          collection: 'cart',
          id: cartItem.id
        })
      } catch (cartError) {
        console.error(`Error clearing cart item ${cartItem.id}:`, cartError)
      }
    }
    
    // Prepare response
    if (errors.length > 0 && salesCreated.length === 0) {
      return Response.json(
        { 
          message: 'Failed to complete sale',
          errors: errors
        }, 
        { 
          status: 500,
          headers: {
            'Access-Control-Allow-Origin': process.env.FRONTEND_URL || 'http://localhost:3001',
            'Access-Control-Allow-Credentials': 'true',
          }
        }
      )
    }
    
    return Response.json(
      { 
        message: 'Sale completed successfully',
        salesCompleted: salesCreated.length,
        totalDomains: domains.length,
        sales: salesCreated,
        errors: errors.length > 0 ? errors : undefined
      }, 
      { 
        status: 200,
        headers: {
          'Access-Control-Allow-Origin': process.env.FRONTEND_URL || 'http://localhost:3001',
          'Access-Control-Allow-Credentials': 'true',
        }
      }
    )
    
  } catch(err) {
    console.error('Sale API Error:', err)
    return Response.json(
      { message: `Internal server error: ${err.message || err}` }, 
      {
        status: 500, 
        headers: {
          'Access-Control-Allow-Origin': process.env.FRONTEND_URL || 'http://localhost:3001',
          'Access-Control-Allow-Credentials': 'true',
        }
      }
    )
  }
}

export const OPTIONS = async (_request) => {
  return new Response(null, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': 'http://localhost:3001',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Content-Type, Accept',
    },
  })
}
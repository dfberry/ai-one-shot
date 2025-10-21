import Fastify from 'fastify';
import dotenv from 'dotenv';
import OpenAI from 'openai';
import path from 'path';
import { extractUrls, fetchUrlContent } from './utils/urlUtils';
import { readFileContent, readFolderContents } from './utils/fileUtils';

dotenv.config();

const fastify = Fastify({ logger: true });

const openai = new OpenAI({
  apiKey: process.env.AZURE_OPENAI_API_KEY,
  baseURL: `${process.env.AZURE_OPENAI_ENDPOINT}openai/deployments/${process.env.AZURE_OPENAI_DEPLOYMENT_NAME}`,
  defaultQuery: { 'api-version': process.env.AZURE_OPENAI_API_VERSION },
  defaultHeaders: {
    'api-key': process.env.AZURE_OPENAI_API_KEY,
  },
});

fastify.register(require('@fastify/static'), {
  root: path.join(__dirname, '../public'),
  prefix: '/',
});

fastify.post('/api/generate', async (request, reply) => {
  console.log('=== API GENERATE REQUEST START ===');
  const { systemPrompt, userPrompt } = request.body as { systemPrompt: string; userPrompt: string };

  console.log('Request body received:', {
    systemPromptLength: systemPrompt?.length || 0,
    userPromptLength: userPrompt?.length || 0,
    systemPromptPreview: systemPrompt?.substring(0, 100) + (systemPrompt?.length > 100 ? '...' : ''),
    userPromptPreview: userPrompt?.substring(0, 100) + (userPrompt?.length > 100 ? '...' : '')
  });

  try {
    console.log('Extracting URLs from user prompt...');
    const urls = extractUrls(userPrompt);
    console.log('URLs found:', urls);
    
    let urlContents = '';

    for (const url of urls) {
      console.log(`Fetching content for URL: ${url}`);
      const content = await fetchUrlContent(url);
      if (content) {
        console.log(`Successfully fetched content from ${url}, length: ${content.length}`);
        urlContents += `\nContent from ${url}:\n${content}`;
      } else {
        console.error(`Could not fetch content for URL: ${url}`);
      }
    }

    const fullPrompt = `${systemPrompt}\n\n${userPrompt}\n\n${urlContents}`;
    console.log('Full prompt prepared, total length:', fullPrompt.length);

    console.log('Making OpenAI API call...');
    console.log('OpenAI config:', {
      model: process.env.AZURE_OPENAI_DEPLOYMENT_NAME,
      hasApiKey: !!process.env.AZURE_OPENAI_API_KEY,
      hasEndpoint: !!process.env.AZURE_OPENAI_ENDPOINT,
      hasDeploymentName: !!process.env.AZURE_OPENAI_DEPLOYMENT_NAME,
      apiKeyPreview: process.env.AZURE_OPENAI_API_KEY ? process.env.AZURE_OPENAI_API_KEY.substring(0, 10) + '...' : 'NOT_SET',
      endpoint: process.env.AZURE_OPENAI_ENDPOINT,
      deploymentName: process.env.AZURE_OPENAI_DEPLOYMENT_NAME
    });

    const response = await openai.chat.completions.create({
      model: process.env.AZURE_OPENAI_DEPLOYMENT_NAME || 'gpt-4o',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: fullPrompt },
      ],
    });

    console.log('OpenAI API response received:', {
      id: response.id,
      model: response.model,
      usage: response.usage,
      choicesLength: response.choices?.length || 0,
      firstChoiceFinishReason: response.choices?.[0]?.finish_reason,
      messageContentLength: response.choices?.[0]?.message?.content?.length || 0,
      messageContentPreview: response.choices?.[0]?.message?.content ? 
        response.choices[0].message.content.substring(0, 200) + (response.choices[0].message.content.length > 200 ? '...' : '') : 
        'NO_CONTENT'
    });

    const answer = response.choices[0].message?.content;
    console.log('Extracted answer:', {
      hasAnswer: !!answer,
      answerLength: answer?.length || 0,
      answerType: typeof answer
    });

    console.log('Sending response to client...');
    const responseData = { answer };
    console.log('Response data being sent:', responseData);
    
    reply.send(responseData);
    console.log('=== API GENERATE REQUEST END (SUCCESS) ===');
  } catch (error: any) {
    console.error('=== API GENERATE REQUEST END (ERROR) ===');
    console.error('Error details:', {
      name: error?.name,
      message: error?.message,
      stack: error?.stack,
      cause: error?.cause
    });
    
    if (error?.response) {
      console.error('OpenAI API error response:', {
        status: error.response.status,
        statusText: error.response.statusText,
        data: error.response.data
      });
    }
    
    reply.status(500).send({ error: 'Failed to generate response', details: error?.message || 'Unknown error' });
  }
});

fastify.post('/api/upload', async (request, reply) => {
  const files = (request.body as any).files as { name: string; content: string }[];
  let fileContents = '';

  for (const file of files) {
    fileContents += `\nContent from ${file.name}:\n${file.content}`;
  }

  reply.send({ fileContents });
});

fastify.listen({ port: 3000 }, (err, address) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
  fastify.log.info(`Server running at ${address}`);
});